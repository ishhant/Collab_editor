"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
require("dotenv/config");
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const ws_1 = require("ws");
const http_1 = __importDefault(require("http"));
const crypto_1 = __importDefault(require("crypto"));
const mongoose_1 = __importDefault(require("mongoose"));
const google_auth_library_1 = require("google-auth-library");
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const Room_1 = require("./models/Room");
const User_1 = require("./models/User");
const SystemSettings_1 = require("./models/SystemSettings");
const AuditLog_1 = require("./models/AuditLog");
const InterviewEvaluation_1 = require("./models/InterviewEvaluation");
const app = (0, express_1.default)();
app.use((0, cors_1.default)());
app.use(express_1.default.json({ limit: '55mb' }));
const MONGODB_URI = process.env.MONGODB_URI || '';
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const GITHUB_CLIENT_ID = process.env.GITHUB_CLIENT_ID || '';
const GITHUB_CLIENT_SECRET = process.env.GITHUB_CLIENT_SECRET || '';
const JWT_SECRET = process.env.JWT_SECRET || 'cosync-dev-secret-change-in-production';
const SUPER_ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'ishantsharma.sharma123@gmail.com').trim().toLowerCase();
const googleClient = new google_auth_library_1.OAuth2Client(GOOGLE_CLIENT_ID);
const BASE_WORKSPACES_LIMIT = 2;
const MAX_REFERRAL_BONUS = 3;
const PLUS_MAX_WORKSPACES = 9999;
const FREE_TOTAL_STORAGE_MB = 10;
const PLUS_TOTAL_STORAGE_MB = 50;
const WORKSPACE_NAME_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9-_ ]{0,39}$/;
const isAdminRecord = (user) => Boolean(user && ((user.email || '').trim().toLowerCase() === SUPER_ADMIN_EMAIL || user.role === 'admin'));
const isPlusRecord = (user) => Boolean(user && (isAdminRecord(user) || user.plan === 'plus'));
const normalizeAnnouncementStyle = (style) => {
    switch (style) {
        case 'green':
        case 'success':
            return 'green';
        case 'amber':
        case 'warning':
            return 'amber';
        case 'red':
        case 'danger':
            return 'red';
        case 'neutral':
        case 'info':
        default:
            return 'neutral';
    }
};
const maskEmailAddress = (email) => {
    const trimmed = (email || '').trim();
    const atIdx = trimmed.indexOf('@');
    if (atIdx <= 0)
        return trimmed;
    const local = trimmed.slice(0, atIdx);
    const domain = trimmed.slice(atIdx + 1);
    if (local.length <= 2) {
        return `${local[0]}***@${domain}`;
    }
    const head = local.slice(0, Math.min(3, local.length - 1));
    const tail = local.slice(-1);
    return `${head}***${tail}@${domain}`;
};
const getEffectiveLimits = (settings) => {
    const baseWorkspaceLimit = Math.max(1, Math.min(20, settings.baseWorkspaceLimit || BASE_WORKSPACES_LIMIT));
    const maxInviteBonus = Math.max(0, Math.min(10, settings.maxInviteBonus ?? MAX_REFERRAL_BONUS));
    const freeTotalStorageMb = Math.max(1, Math.min(500, settings.freeTotalStorageMb || FREE_TOTAL_STORAGE_MB));
    const plusTotalStorageMb = Math.max(freeTotalStorageMb, Math.min(5000, settings.plusTotalStorageMb || PLUS_TOTAL_STORAGE_MB));
    return {
        baseWorkspaceLimit,
        maxInviteBonus,
        freeTotalStorageMb,
        freeTotalStorageBytes: freeTotalStorageMb * 1024 * 1024,
        plusTotalStorageMb,
        plusTotalStorageBytes: plusTotalStorageMb * 1024 * 1024
    };
};
const recordAuditLog = async (actor, action, targetType, targetId, targetLabel, details = '') => {
    try {
        await AuditLog_1.AuditLogModel.create({
            actorId: actor.userId,
            actorName: actor.name,
            actorEmail: actor.email,
            action,
            targetType,
            targetId,
            targetLabel,
            details
        });
    }
    catch (err) {
        console.error('Failed to write audit log:', err);
    }
};
const getSystemSettings = async () => {
    let settings = await SystemSettings_1.SystemSettingsModel.findOne({ key: 'global' });
    if (!settings) {
        settings = await SystemSettings_1.SystemSettingsModel.create({
            key: 'global',
            freeTotalStorageMb: FREE_TOTAL_STORAGE_MB,
            plusTotalStorageMb: PLUS_TOTAL_STORAGE_MB,
            quotaTierVersion: 2
        });
    }
    else if ((settings.quotaTierVersion || 0) < 2) {
        settings.freeTotalStorageMb = FREE_TOTAL_STORAGE_MB;
        settings.plusTotalStorageMb = PLUS_TOTAL_STORAGE_MB;
        settings.quotaTierVersion = 2;
        await settings.save();
    }
    return settings;
};
const SAMPLE_WORKSPACE_FILES = [
    {
        name: 'README.md',
        type: 'file',
        language: 'markdown',
        content: '# Interactive Playground\n\nWelcome to your collaborative workspace.\n\n1. Click Share in the top bar to copy an invite link for your team.\n2. Open app.js or index.html to edit code together in real time.\n3. Join Voice chat and hold Space (or Alt+Space) for Push-to-Talk.\n'
    },
    {
        name: 'app.js',
        type: 'file',
        language: 'javascript',
        content: 'function greetCollaborator(name) {\n  return `Hello ${name}, edits sync live across every screen!`;\n}\n\nconsole.log(greetCollaborator("Team"));\n'
    },
    {
        name: 'index.html',
        type: 'file',
        language: 'html',
        content: '<div class="welcome-card">\n  <h1>CoSync Playground</h1>\n  <p>Edit this HTML and styles.css together in real time.</p>\n</div>\n'
    },
    {
        name: 'styles.css',
        type: 'file',
        language: 'css',
        content: 'body {\n  font-family: system-ui, sans-serif;\n  background: #0b0d10;\n  color: #e7ebf2;\n  padding: 24px;\n}\n\n.welcome-card {\n  border: 1px solid #6366f1;\n  border-radius: 10px;\n  padding: 20px;\n}\n'
    }
];
const ensureUserReferralAndLimit = async (userId) => {
    const [user, settings] = await Promise.all([
        User_1.UserModel.findById(userId),
        getSystemSettings()
    ]);
    const limits = getEffectiveLimits(settings);
    if (!user) {
        return {
            limit: limits.baseWorkspaceLimit,
            bonus: 0,
            extraSlots: 0,
            referralCode: '',
            hasCompletedTour: false,
            isAdmin: false,
            isPlus: false,
            role: 'user',
            plan: 'free',
            totalStorageLimitBytes: limits.freeTotalStorageBytes,
            limits
        };
    }
    let dirty = false;
    if (!user.referralCode) {
        user.referralCode = crypto_1.default.randomBytes(4).toString('hex');
        dirty = true;
    }
    const superAdmin = (user.email || '').trim().toLowerCase() === SUPER_ADMIN_EMAIL;
    if (superAdmin && user.role !== 'admin') {
        user.role = 'admin';
        dirty = true;
    }
    if (superAdmin && user.plan !== 'plus') {
        user.plan = 'plus';
        dirty = true;
    }
    if (dirty) {
        await user.save();
    }
    const isAdmin = isAdminRecord(user);
    const isPlus = isPlusRecord(user);
    const bonus = Math.min(limits.maxInviteBonus, user.referralBonusWorkspaces || 0);
    const extraSlots = Math.max(0, user.extraWorkspaceSlots || 0);
    return {
        limit: isPlus ? PLUS_MAX_WORKSPACES : limits.baseWorkspaceLimit + bonus + extraSlots,
        bonus,
        extraSlots,
        referralCode: user.referralCode,
        hasCompletedTour: Boolean(user.hasCompletedTour),
        isAdmin,
        isPlus,
        role: isAdmin ? 'admin' : 'user',
        plan: isPlus ? 'plus' : 'free',
        totalStorageLimitBytes: isPlus ? limits.plusTotalStorageBytes : limits.freeTotalStorageBytes,
        limits
    };
};
const IGNORED_PATH_PREFIXES = [
    'node_modules/', '.git/', 'dist/', 'build/', '.next/', 'out/',
    'coverage/', '.venv/', 'venv/', '__pycache__/', '.vscode/', '.idea/'
];
const IGNORED_EXACT_NAMES = new Set([
    'node_modules', '.git', 'dist', 'build', '.next', 'out',
    'coverage', '.venv', 'venv', '__pycache__', '.vscode', '.idea',
    'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml'
]);
const BINARY_EXTENSIONS = new Set([
    'png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'svg', 'bmp', 'avif', 'heic', 'heif', 'tif', 'tiff',
    'pdf', 'doc', 'docx', 'xls', 'xlsx', 'xlsm', 'ppt', 'pptx',
    'zip', 'tar', 'gz', 'rar', '7z', 'exe', 'dll', 'so', 'dylib', 'wasm', 'pyc', 'pyo', 'class', 'jar',
    'sqlite', 'sqlite3', 'db', 'bin', 'dat',
    'woff', 'woff2', 'ttf', 'eot', 'otf', 'mp4', 'mp3', 'wav', 'avi', 'mov'
]);
const classifyGitHubSkipReason = (itemPath, size, maxSingleBytes = PLUS_TOTAL_STORAGE_MB * 1024 * 1024) => {
    const parts = itemPath.split('/');
    if (parts.some((p) => IGNORED_EXACT_NAMES.has(p)))
        return 'ignoredPaths';
    if (IGNORED_PATH_PREFIXES.some((prefix) => itemPath.startsWith(prefix)))
        return 'ignoredPaths';
    const ext = itemPath.split('.').pop()?.toLowerCase() || '';
    if (BINARY_EXTENSIONS.has(ext))
        return 'binaryFiles';
    if (typeof size === 'number' && size > maxSingleBytes)
        return 'oversizedFiles';
    return null;
};
const shouldSkipGitHubPath = (itemPath, size, maxSingleBytes = PLUS_TOTAL_STORAGE_MB * 1024 * 1024) => classifyGitHubSkipReason(itemPath, size, maxSingleBytes) !== null;
const createShareCode = () => crypto_1.default.randomBytes(6).toString('base64url');
class GithubApiError extends Error {
    status;
    constructor(message, status) {
        super(message);
        this.status = status;
    }
}
const githubFetch = async (url, token, options = {}) => {
    const headers = {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'CoSync-App',
        ...(options.headers || {})
    };
    const res = await fetch(url, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        throw new GithubApiError(data.message || `GitHub API error (${res.status})`, res.status);
    }
    return data;
};
const computeGitBlobSha = (content) => {
    const buf = Buffer.from(content, 'utf8');
    const header = Buffer.from(`blob ${buf.length}\0`, 'utf8');
    return crypto_1.default.createHash('sha1').update(Buffer.concat([header, buf])).digest('hex');
};
const computeSimpleLineDiff = (oldText, newText) => {
    const oldLines = oldText.split('\n');
    const newLines = newText.split('\n');
    const oldSet = new Map();
    for (const line of oldLines) {
        oldSet.set(line, (oldSet.get(line) || 0) + 1);
    }
    let additions = 0;
    let deletions = 0;
    const newSet = new Map();
    for (const line of newLines) {
        newSet.set(line, (newSet.get(line) || 0) + 1);
        const count = oldSet.get(line) || 0;
        if (count > 0) {
            oldSet.set(line, count - 1);
        }
        else {
            additions += 1;
        }
    }
    for (const [, remaining] of oldSet) {
        deletions += remaining;
    }
    const preview = [];
    const maxLines = Math.max(oldLines.length, newLines.length);
    for (let i = 0; i < maxLines && preview.length < 18; i++) {
        const o = oldLines[i];
        const n = newLines[i];
        if (o !== n) {
            if (o !== undefined)
                preview.push(`- ${o}`);
            if (n !== undefined)
                preview.push(`+ ${n}`);
        }
    }
    return { additions, deletions, preview };
};
const escapeRegex = (val) => val.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const connectMongoWithRetry = () => {
    mongoose_1.default.connect(MONGODB_URI, { serverSelectionTimeoutMS: 8000 })
        .then(async () => {
        console.log('Connected to MongoDB Successfully!');
        try {
            await User_1.UserModel.updateOne({ email: new RegExp(`^${escapeRegex(SUPER_ADMIN_EMAIL)}$`, 'i') }, { $set: { role: 'admin', isSuspended: false } });
        }
        catch (syncErr) {
            console.error('Super admin sync error:', syncErr);
        }
    })
        .catch((err) => {
        console.error('MongoDB Connection Error:', err);
        setTimeout(connectMongoWithRetry, 4000);
    });
};
connectMongoWithRetry();
const detectLanguage = (fileName) => {
    const ext = fileName.split('.').pop()?.toLowerCase() || '';
    switch (ext) {
        case 'py': return 'python';
        case 'html':
        case 'htm': return 'html';
        case 'css':
        case 'scss': return 'css';
        case 'json': return 'json';
        case 'jsx': return 'javascriptreact';
        case 'tsx': return 'typescriptreact';
        case 'ts': return 'typescript';
        case 'md': return 'markdown';
        case 'js':
        case 'mjs':
        case 'cjs': return 'javascript';
        default: return 'text';
    }
};
const getRoomLanguages = (files) => {
    const seen = new Set();
    for (const f of files) {
        if (f.type !== 'folder' && f.language && f.language !== 'text') {
            seen.add(f.language);
        }
    }
    return Array.from(seen).slice(0, 5);
};
const getRoomLanguageStats = (files) => {
    const counts = new Map();
    let total = 0;
    for (const f of files) {
        if (f.type !== 'folder' && f.language && f.language !== 'text') {
            const weight = Math.max(1, Buffer.byteLength(f.content || '', 'utf8'));
            counts.set(f.language, (counts.get(f.language) || 0) + weight);
            total += weight;
        }
    }
    if (total === 0)
        return [];
    const entries = Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4);
    const topTotal = entries.reduce((acc, [, v]) => acc + v, 0);
    if (topTotal === 0)
        return [];
    const exact = entries.map(([language, bytes]) => {
        const raw = (bytes / topTotal) * 100;
        return { language, floor: Math.floor(raw), remainder: raw - Math.floor(raw) };
    });
    let remaining = 100 - exact.reduce((acc, e) => acc + e.floor, 0);
    const order = [...exact].map((e, i) => ({ i, r: e.remainder })).sort((a, b) => b.r - a.r);
    const percents = exact.map((e) => e.floor);
    let k = 0;
    while (remaining > 0 && order.length > 0) {
        percents[order[k % order.length].i] += 1;
        remaining -= 1;
        k += 1;
    }
    return entries
        .map(([language], idx) => ({ language, percent: percents[idx] }))
        .filter((item) => item.percent > 0);
};
const getRoomTotalBytes = (files) => {
    let total = 0;
    for (const f of files) {
        if (f.type !== 'folder') {
            total += Buffer.byteLength(f.content || '', 'utf8');
        }
    }
    return total;
};
const getRoomCreatorId = (createdBy) => {
    if (!createdBy)
        return '';
    if (typeof createdBy === 'object' && '_id' in createdBy) {
        return String(createdBy._id || '');
    }
    return String(createdBy);
};
const getUserRoomAccess = (room, user) => {
    if (user.isGuest) {
        const canGuestAccess = room.mode === 'interview' &&
            Boolean(room.interview?.allowGuestJoin) &&
            Boolean(room.roomId) &&
            user.guestRoomId === room.roomId;
        if (!canGuestAccess) {
            return { allowed: false, isOwner: false, role: 'viewer', isAdminView: false };
        }
        const ended = room.interview?.status === 'ended';
        const role = ended || room.shareRole === 'viewer' ? 'viewer' : 'editor';
        return { allowed: true, isOwner: false, role, isAdminView: false };
    }
    const isOwner = getRoomCreatorId(room.createdBy) === user.userId;
    if (isOwner) {
        return { allowed: true, isOwner: true, role: 'editor', isAdminView: false };
    }
    if (user.isAdmin) {
        return { allowed: true, isOwner: false, role: 'viewer', isAdminView: true };
    }
    if (room.shareVisibility === 'invited') {
        const allowedEmails = (room.invitedEmails || []).map((e) => e.toLowerCase());
        if (!allowedEmails.includes(user.email.toLowerCase())) {
            return { allowed: false, isOwner: false, role: 'viewer', isAdminView: false };
        }
    }
    if (room.mode === 'interview' && room.interview?.status === 'ended') {
        return { allowed: true, isOwner: false, role: 'viewer', isAdminView: false };
    }
    const role = room.shareRole === 'viewer' ? 'viewer' : 'editor';
    return { allowed: true, isOwner: false, role, isAdminView: false };
};
const computeInterviewRemainingSeconds = (interview) => {
    if (!interview)
        return 0;
    const durationMinutes = Number(interview.durationMinutes || 0);
    if (durationMinutes <= 0)
        return 0;
    const baseRemaining = Math.max(0, Number(interview.remainingSeconds ?? durationMinutes * 60));
    if (interview.status === 'live' && interview.lastResumedAt) {
        const elapsedSec = Math.max(0, Math.floor((Date.now() - new Date(interview.lastResumedAt).getTime()) / 1000));
        return Math.max(0, baseRemaining - elapsedSec);
    }
    return baseRemaining;
};
const formatInterviewSummary = (interview) => ({
    status: (interview?.status || 'waiting'),
    durationMinutes: Number(interview?.durationMinutes ?? 45),
    remainingSeconds: computeInterviewRemainingSeconds(interview),
    lastResumedAt: interview?.lastResumedAt || null,
    endedAt: interview?.endedAt || null,
    requireLobby: interview?.requireLobby !== false,
    allowGuestJoin: interview?.allowGuestJoin !== false,
    promptMarkdown: interview?.promptMarkdown || '',
    candidateName: interview?.candidateName || '',
    templateKind: interview?.templateKind || 'js-dsa'
});
const formatRoomSummary = (room) => {
    const ownerObj = room.createdBy && typeof room.createdBy === 'object' && 'name' in room.createdBy
        ? room.createdBy
        : null;
    return {
        roomId: room.roomId,
        shareCode: room.shareCode || room.roomId,
        name: room.name || 'Untitled Workspace',
        mode: room.mode === 'interview' ? 'interview' : 'workspace',
        ownerName: ownerObj?.name || '',
        githubRepo: room.githubRepo || '',
        githubBranch: room.githubBranch || '',
        isPinned: Boolean(room.isPinned),
        isArchived: Boolean(room.isArchived),
        isSample: Boolean(room.isSample),
        shareVisibility: room.shareVisibility || 'invited',
        shareRole: room.shareRole || 'viewer',
        collaboratorCount: Array.isArray(room.invitedEmails) ? room.invitedEmails.length : 0,
        lastOpenedByName: room.lastOpenedByName || '',
        lastOpenedAt: room.lastOpenedAt || null,
        fileCount: room.files.filter((f) => f.type !== 'folder').length,
        totalBytes: getRoomTotalBytes(room.files),
        languages: getRoomLanguages(room.files),
        languageStats: getRoomLanguageStats(room.files),
        updatedAt: room.lastEditedAt || room.updatedAt,
        ...(room.mode === 'interview' ? { interview: formatInterviewSummary(room.interview) } : {})
    };
};
const handleGithubRouteError = (res, error, fallbackMessage) => {
    if (error instanceof GithubApiError && error.status === 401) {
        res.status(401).json({
            error: 'GitHub authorization expired or was revoked. Reconnect GitHub to continue.',
            needsReconnect: true
        });
        return;
    }
    const status = error instanceof GithubApiError && error.status >= 400 && error.status < 600
        ? error.status
        : 500;
    res.status(status).json({ error: error instanceof Error ? error.message : fallbackMessage });
};
const formatBytesServer = (bytes) => {
    if (bytes < 1024)
        return `${bytes} B`;
    if (bytes < 1024 * 1024)
        return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};
const checkWorkspaceImportLimits = async (userId, excludeRoomId, incomingBytes, isPlus, limits) => {
    const query = { createdBy: userId };
    if (excludeRoomId)
        query.roomId = { $ne: excludeRoomId };
    const otherRooms = await Room_1.RoomModel.find(query).select('files');
    const usedOtherBytes = otherRooms.reduce((sum, r) => sum + getRoomTotalBytes(r.files), 0);
    const totalLimitBytes = isPlus ? limits.plusTotalStorageBytes : limits.freeTotalStorageBytes;
    const totalLimitMb = isPlus ? limits.plusTotalStorageMb : limits.freeTotalStorageMb;
    const remainingBytes = Math.max(0, totalLimitBytes - usedOtherBytes);
    if (incomingBytes > remainingBytes) {
        if (usedOtherBytes === 0) {
            return `Workspace exceeds your ${totalLimitMb} MB ${isPlus ? 'Plus' : 'Free'} plan storage limit.`;
        }
        return `Workspace (${formatBytesServer(incomingBytes)}) exceeds your remaining ${isPlus ? 'Plus' : 'Free'} plan storage (${formatBytesServer(remainingBytes)} left of ${totalLimitMb} MB).`;
    }
    return null;
};
const requireAuth = async (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        res.status(401).json({ error: 'Authentication required' });
        return;
    }
    const token = authHeader.split(' ')[1];
    try {
        const decoded = jsonwebtoken_1.default.verify(token, JWT_SECRET);
        if (mongoose_1.default.connection.readyState !== 1) {
            res.status(503).json({ error: 'Database connection warming up' });
            return;
        }
        if (decoded.isGuest && decoded.guestRoomId) {
            const guestRoom = await Room_1.RoomModel.findOne({ roomId: decoded.guestRoomId }).select('mode interview.allowGuestJoin');
            if (!guestRoom || guestRoom.mode !== 'interview' || !guestRoom.interview?.allowGuestJoin) {
                res.status(401).json({ error: 'Guest interview access has expired or been disabled.' });
                return;
            }
            req.user = {
                ...decoded,
                isAdmin: false,
                isGuest: true
            };
            next();
            return;
        }
        const dbUser = await User_1.UserModel.findById(decoded.userId).select('role email isSuspended suspensionReason lastActiveAt');
        if (!dbUser) {
            res.status(401).json({ error: 'Account not found' });
            return;
        }
        const adminFlag = isAdminRecord(dbUser);
        if (dbUser.isSuspended && (dbUser.email || '').trim().toLowerCase() !== SUPER_ADMIN_EMAIL) {
            const reasonSuffix = dbUser.suspensionReason ? ` Reason: ${dbUser.suspensionReason}` : '';
            res.status(403).json({ error: `Your account has been suspended by an administrator.${reasonSuffix}` });
            return;
        }
        const lastActive = dbUser.lastActiveAt ? new Date(dbUser.lastActiveAt).getTime() : 0;
        if (Date.now() - lastActive > 60000) {
            User_1.UserModel.updateOne({ _id: dbUser._id }, { $set: { lastActiveAt: new Date() } }).catch(() => { });
        }
        req.user = {
            ...decoded,
            email: dbUser.email,
            isAdmin: adminFlag
        };
        next();
    }
    catch {
        res.status(401).json({ error: 'Invalid or expired token' });
    }
};
const requireAdmin = (req, res, next) => {
    if (!req.user?.isAdmin) {
        res.status(403).json({ error: 'Admin access required' });
        return;
    }
    next();
};
const requireNonGuest = (req, res, next) => {
    if (req.user?.isGuest) {
        res.status(403).json({ error: 'Sign in with Google or GitHub to access workspaces and dashboard.' });
        return;
    }
    next();
};
app.get('/api/system/status', async (req, res) => {
    try {
        const settings = await getSystemSettings();
        const limits = getEffectiveLimits(settings);
        const expiresAt = settings.announcementExpiresAt ? new Date(settings.announcementExpiresAt) : null;
        const isExpired = Boolean(expiresAt && expiresAt.getTime() <= Date.now());
        res.json({
            announcementText: isExpired ? '' : (settings.announcementText || ''),
            announcementType: normalizeAnnouncementStyle(settings.announcementType),
            announcementAudience: settings.announcementAudience || 'all',
            announcementExpiresAt: expiresAt && !isExpired ? expiresAt.toISOString() : null,
            pauseNewSignups: Boolean(settings.pauseNewSignups),
            pauseRoomCreation: Boolean(settings.pauseRoomCreation),
            maintenanceMode: Boolean(settings.maintenanceMode),
            limits: {
                baseWorkspaceLimit: limits.baseWorkspaceLimit,
                maxInviteBonus: limits.maxInviteBonus,
                freeTotalStorageMb: limits.freeTotalStorageMb,
                plusTotalStorageMb: limits.plusTotalStorageMb
            }
        });
    }
    catch {
        res.status(500).json({ error: 'Failed to load system status' });
    }
});
app.get('/api/voice/ice-servers', requireAuth, async (_req, res) => {
    const defaultStun = [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' }
    ];
    const cfKeyId = process.env.CLOUDFLARE_TURN_KEY_ID || '';
    const cfToken = process.env.CLOUDFLARE_TURN_API_TOKEN || '';
    if (cfKeyId && cfToken) {
        try {
            const cfRes = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(cfKeyId)}/credentials/generate-ice-servers`, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${cfToken}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ ttl: 86400 })
            });
            if (cfRes.ok) {
                const cfData = await cfRes.json();
                const servers = Array.isArray(cfData?.iceServers)
                    ? cfData.iceServers
                    : cfData?.iceServers
                        ? [cfData.iceServers]
                        : [];
                if (servers.length > 0) {
                    res.json({ iceServers: [...defaultStun, ...servers], hasTurn: true, provider: 'cloudflare' });
                    return;
                }
            }
        }
        catch (err) {
            console.warn('Cloudflare TURN fetch failed, falling back:', err);
        }
    }
    const meteredDomain = (process.env.METERED_DOMAIN || '').replace(/^https?:\/\//, '').replace(/\/+$/, '');
    const meteredApiKey = process.env.METERED_API_KEY || '';
    if (meteredDomain && meteredApiKey) {
        try {
            const mRes = await fetch(`https://${meteredDomain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(meteredApiKey)}`);
            if (mRes.ok) {
                const mData = await mRes.json();
                if (Array.isArray(mData) && mData.length > 0) {
                    res.json({ iceServers: mData, hasTurn: true, provider: 'metered' });
                    return;
                }
            }
        }
        catch (err) {
            console.warn('Metered TURN fetch failed, falling back:', err);
        }
    }
    const customTurnUrls = (process.env.TURN_URLS || '')
        .split(',')
        .map((u) => u.trim())
        .filter(Boolean);
    const customTurnUser = process.env.TURN_USERNAME || '';
    const customTurnPass = process.env.TURN_CREDENTIAL || '';
    if (customTurnUrls.length > 0 && customTurnUser && customTurnPass) {
        res.json({
            iceServers: [
                ...defaultStun,
                {
                    urls: customTurnUrls,
                    username: customTurnUser,
                    credential: customTurnPass
                }
            ],
            hasTurn: true,
            provider: 'custom'
        });
        return;
    }
    res.json({ iceServers: defaultStun, hasTurn: false, provider: 'stun-only' });
});
app.get('/', (req, res) => {
    res.send('Hello from the CoSync Backend!');
});
const issueAuthSession = (user, limits) => {
    const adminFlag = isAdminRecord(user);
    const plusFlag = isPlusRecord(user);
    const token = jsonwebtoken_1.default.sign({
        userId: user._id.toString(),
        name: user.name,
        email: user.email,
        picture: user.picture || '',
        isAdmin: adminFlag
    }, JWT_SECRET, { expiresIn: '7d' });
    return {
        token,
        user: {
            id: user._id.toString(),
            name: user.name,
            email: user.email,
            picture: user.picture || '',
            role: adminFlag ? 'admin' : 'user',
            plan: plusFlag ? 'plus' : 'free',
            isAdmin: adminFlag,
            extraWorkspaceSlots: Math.max(0, user.extraWorkspaceSlots || 0),
            referralCode: user.referralCode || '',
            referralBonusWorkspaces: Math.min(limits.maxInviteBonus, user.referralBonusWorkspaces || 0),
            hasCompletedTour: Boolean(user.hasCompletedTour)
        }
    };
};
app.post('/api/auth/google', async (req, res) => {
    try {
        const { credential, referralCode } = req.body;
        if (!credential) {
            res.status(400).json({ error: 'Missing Google credential' });
            return;
        }
        if (!GOOGLE_CLIENT_ID) {
            res.status(500).json({ error: 'GOOGLE_CLIENT_ID is not configured on the server' });
            return;
        }
        if (mongoose_1.default.connection.readyState !== 1) {
            res.status(503).json({ error: 'Database is connecting. Please try again in a few seconds.' });
            return;
        }
        let payload;
        try {
            const ticket = await googleClient.verifyIdToken({
                idToken: credential,
                audience: GOOGLE_CLIENT_ID
            });
            payload = ticket.getPayload();
        }
        catch (verifyErr) {
            console.error('Google token verification error:', verifyErr);
            res.status(401).json({ error: 'Invalid or expired Google Sign-In token' });
            return;
        }
        if (!payload || !payload.sub || !payload.email) {
            res.status(401).json({ error: 'Invalid Google token' });
            return;
        }
        const normalizedEmail = payload.email.trim().toLowerCase();
        const isSuperAdmin = normalizedEmail === SUPER_ADMIN_EMAIL;
        const settings = await getSystemSettings();
        const limits = getEffectiveLimits(settings);
        let user = await User_1.UserModel.findOne({ googleId: payload.sub });
        if (!user) {
            user = await User_1.UserModel.findOne({ email: new RegExp(`^${escapeRegex(normalizedEmail)}$`, 'i') });
        }
        if (!user) {
            if (settings.pauseNewSignups && !isSuperAdmin) {
                res.status(403).json({ error: 'New signups are temporarily paused.' });
                return;
            }
            const cleanRef = typeof referralCode === 'string' ? referralCode.trim().toLowerCase() : '';
            const referrer = cleanRef ? await User_1.UserModel.findOne({ referralCode: cleanRef }) : null;
            user = await User_1.UserModel.create({
                googleId: payload.sub,
                name: payload.name || payload.email.split('@')[0],
                email: normalizedEmail,
                picture: payload.picture || '',
                role: isSuperAdmin ? 'admin' : 'user',
                plan: isSuperAdmin ? 'plus' : 'free',
                referralCode: crypto_1.default.randomBytes(4).toString('hex'),
                referredBy: referrer ? referrer._id : null,
                lastActiveAt: new Date(),
                hasCompletedTour: false
            });
            if (referrer && (referrer.referralBonusWorkspaces || 0) < limits.maxInviteBonus) {
                referrer.referralBonusWorkspaces = (referrer.referralBonusWorkspaces || 0) + 1;
                await referrer.save();
            }
        }
        else {
            if (user.isSuspended && !isSuperAdmin) {
                const reasonSuffix = user.suspensionReason ? ` Reason: ${user.suspensionReason}` : '';
                res.status(403).json({ error: `Your account has been suspended by an administrator.${reasonSuffix}` });
                return;
            }
            if (!user.googleId) {
                user.googleId = payload.sub;
            }
            user.name = payload.name || user.name;
            user.picture = payload.picture || user.picture;
            user.lastActiveAt = new Date();
            if (isSuperAdmin && user.role !== 'admin') {
                user.role = 'admin';
            }
            if (isSuperAdmin && user.plan !== 'plus') {
                user.plan = 'plus';
            }
            if (!user.referralCode) {
                user.referralCode = crypto_1.default.randomBytes(4).toString('hex');
            }
            await user.save();
        }
        await recordAuditLog({ userId: user._id.toString(), name: user.name, email: user.email }, 'user_sign_in', 'user', user._id.toString(), user.name, 'Signed in with Google');
        res.json(issueAuthSession(user, limits));
    }
    catch (error) {
        console.error('Google auth error:', error);
        res.status(401).json({ error: 'Google authentication failed' });
    }
});
app.post('/api/auth/github', async (req, res) => {
    try {
        const { code, referralCode } = req.body;
        if (!code) {
            res.status(400).json({ error: 'Missing GitHub authorization code' });
            return;
        }
        if (!GITHUB_CLIENT_ID || !GITHUB_CLIENT_SECRET) {
            res.status(500).json({ error: 'GitHub OAuth is not configured on the server' });
            return;
        }
        if (mongoose_1.default.connection.readyState !== 1) {
            res.status(503).json({ error: 'Database is connecting. Please try again in a few seconds.' });
            return;
        }
        const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json'
            },
            body: JSON.stringify({
                client_id: GITHUB_CLIENT_ID,
                client_secret: GITHUB_CLIENT_SECRET,
                code
            })
        });
        const tokenData = await tokenRes.json();
        if (!tokenData.access_token) {
            res.status(400).json({ error: tokenData.error_description || 'Failed to exchange GitHub code' });
            return;
        }
        const ghUser = await githubFetch('https://api.github.com/user', tokenData.access_token);
        const githubIdStr = ghUser?.id ? String(ghUser.id) : '';
        let resolvedEmail = typeof ghUser?.email === 'string' && ghUser.email.trim() ? ghUser.email.trim().toLowerCase() : '';
        if (!resolvedEmail) {
            try {
                const emailsList = await githubFetch('https://api.github.com/user/emails', tokenData.access_token);
                if (Array.isArray(emailsList)) {
                    const primaryVerified = emailsList.find((e) => e.primary && e.verified && e.email);
                    const anyVerified = emailsList.find((e) => e.verified && e.email);
                    resolvedEmail = (primaryVerified?.email || anyVerified?.email || '').trim().toLowerCase();
                }
            }
            catch {
            }
        }
        if (!githubIdStr || !resolvedEmail) {
            res.status(400).json({ error: 'A verified GitHub email is required to sign in.' });
            return;
        }
        const isSuperAdmin = resolvedEmail === SUPER_ADMIN_EMAIL;
        const settings = await getSystemSettings();
        const limits = getEffectiveLimits(settings);
        let user = await User_1.UserModel.findOne({ githubId: githubIdStr });
        if (!user) {
            user = await User_1.UserModel.findOne({ email: new RegExp(`^${escapeRegex(resolvedEmail)}$`, 'i') });
        }
        if (!user) {
            if (settings.pauseNewSignups && !isSuperAdmin) {
                res.status(403).json({ error: 'New signups are temporarily paused.' });
                return;
            }
            const cleanRef = typeof referralCode === 'string' ? referralCode.trim().toLowerCase() : '';
            const referrer = cleanRef ? await User_1.UserModel.findOne({ referralCode: cleanRef }) : null;
            user = await User_1.UserModel.create({
                githubId: githubIdStr,
                githubUsername: ghUser.login || '',
                githubAccessToken: tokenData.access_token,
                name: ghUser.name || ghUser.login || resolvedEmail.split('@')[0],
                email: resolvedEmail,
                picture: ghUser.avatar_url || '',
                role: isSuperAdmin ? 'admin' : 'user',
                plan: isSuperAdmin ? 'plus' : 'free',
                referralCode: crypto_1.default.randomBytes(4).toString('hex'),
                referredBy: referrer ? referrer._id : null,
                lastActiveAt: new Date(),
                hasCompletedTour: false
            });
            if (referrer && (referrer.referralBonusWorkspaces || 0) < limits.maxInviteBonus) {
                referrer.referralBonusWorkspaces = (referrer.referralBonusWorkspaces || 0) + 1;
                await referrer.save();
            }
        }
        else {
            if (user.isSuspended && !isSuperAdmin) {
                const reasonSuffix = user.suspensionReason ? ` Reason: ${user.suspensionReason}` : '';
                res.status(403).json({ error: `Your account has been suspended by an administrator.${reasonSuffix}` });
                return;
            }
            user.githubId = githubIdStr;
            user.githubUsername = ghUser.login || user.githubUsername || '';
            user.githubAccessToken = tokenData.access_token;
            if (!user.picture && ghUser.avatar_url) {
                user.picture = ghUser.avatar_url;
            }
            user.lastActiveAt = new Date();
            if (isSuperAdmin && user.role !== 'admin') {
                user.role = 'admin';
            }
            if (isSuperAdmin && user.plan !== 'plus') {
                user.plan = 'plus';
            }
            if (!user.referralCode) {
                user.referralCode = crypto_1.default.randomBytes(4).toString('hex');
            }
            await user.save();
        }
        await recordAuditLog({ userId: user._id.toString(), name: user.name, email: user.email }, 'user_sign_in', 'user', user._id.toString(), user.name, `Signed in with GitHub (@${user.githubUsername || 'github'})`);
        res.json(issueAuthSession(user, limits));
    }
    catch (error) {
        console.error('GitHub auth error:', error);
        res.status(500).json({ error: error instanceof Error ? error.message : 'GitHub sign-in failed' });
    }
});
app.get('/api/auth/me', requireAuth, async (req, res) => {
    if (req.user.isGuest) {
        res.json({
            user: {
                id: req.user.userId,
                name: req.user.name,
                email: req.user.email,
                picture: '',
                role: 'user',
                plan: 'free',
                isAdmin: false,
                isGuest: true,
                guestRoomId: req.user.guestRoomId || ''
            }
        });
        return;
    }
    const info = await ensureUserReferralAndLimit(req.user.userId);
    res.json({
        user: {
            id: req.user.userId,
            name: req.user.name,
            email: req.user.email,
            picture: req.user.picture || '',
            role: info.role,
            plan: info.plan,
            isAdmin: info.isAdmin,
            extraWorkspaceSlots: info.extraSlots,
            referralCode: info.referralCode,
            referralBonusWorkspaces: info.bonus,
            hasCompletedTour: info.hasCompletedTour
        }
    });
});
app.get('/api/join/:code/preview', async (req, res) => {
    try {
        const rawCode = Array.isArray(req.params.code) ? req.params.code[0] : req.params.code;
        const code = (rawCode || '').trim();
        if (!code) {
            res.status(404).json({ error: 'Invalid invite link' });
            return;
        }
        const room = await Room_1.RoomModel.findOne({ $or: [{ shareCode: code }, { roomId: code }] })
            .select('roomId shareCode name mode shareVisibility createdBy interview.status interview.durationMinutes interview.requireLobby interview.allowGuestJoin')
            .populate('createdBy', 'name');
        if (!room) {
            res.status(404).json({ error: 'Invite link not found or expired.' });
            return;
        }
        const ownerDoc = room.createdBy;
        res.json({
            roomId: room.roomId,
            shareCode: room.shareCode || room.roomId,
            name: room.name || 'Untitled Workspace',
            mode: room.mode === 'interview' ? 'interview' : 'workspace',
            ownerName: ownerDoc?.name || 'Host',
            shareVisibility: room.shareVisibility || 'invited',
            allowGuestJoin: Boolean(room.mode === 'interview' && room.interview?.allowGuestJoin),
            requireLobby: Boolean(room.mode === 'interview' && room.interview?.requireLobby),
            interviewStatus: room.mode === 'interview' ? (room.interview?.status || 'waiting') : undefined,
            durationMinutes: room.mode === 'interview' ? Number(room.interview?.durationMinutes ?? 45) : undefined
        });
    }
    catch (error) {
        console.error('Invite preview error:', error);
        res.status(500).json({ error: 'Failed to inspect invite link' });
    }
});
app.post('/api/auth/guest-interview', async (req, res) => {
    try {
        const settings = await getSystemSettings();
        if (settings.maintenanceMode) {
            res.status(503).json({ error: 'CoSync is currently in maintenance mode.', maintenanceMode: true });
            return;
        }
        const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
        const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
        const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
        if (!code) {
            res.status(400).json({ error: 'Interview code is required.' });
            return;
        }
        if (rawName.length < 2 || rawName.length > 50) {
            res.status(400).json({ error: 'Please enter your name (2 to 50 characters).' });
            return;
        }
        const room = await Room_1.RoomModel.findOne({ $or: [{ shareCode: code }, { roomId: code }] });
        if (!room || room.mode !== 'interview') {
            res.status(404).json({ error: 'Interview room not found.' });
            return;
        }
        if (!room.interview?.allowGuestJoin) {
            res.status(403).json({ error: 'Guest join is disabled for this interview. Sign in with Google or GitHub.' });
            return;
        }
        if (room.shareVisibility === 'invited') {
            const allowedEmails = (room.invitedEmails || []).map((e) => e.toLowerCase());
            if (!rawEmail || !allowedEmails.includes(rawEmail)) {
                res.status(403).json({ error: 'This interview is restricted to invited emails. Enter your invited email or sign in.' });
                return;
            }
        }
        const guestId = `guest_${crypto_1.default.randomUUID()}`;
        const guestEmail = rawEmail || `${guestId}@guest.cosync`;
        const payload = {
            userId: guestId,
            name: rawName,
            email: guestEmail,
            picture: '',
            isAdmin: false,
            isGuest: true,
            guestRoomId: room.roomId
        };
        const token = jsonwebtoken_1.default.sign(payload, JWT_SECRET, { expiresIn: '12h' });
        res.json({
            token,
            roomId: room.roomId,
            user: {
                id: guestId,
                name: rawName,
                email: guestEmail,
                picture: '',
                role: 'user',
                plan: 'free',
                isAdmin: false,
                isGuest: true,
                guestRoomId: room.roomId
            }
        });
    }
    catch (error) {
        console.error('Guest interview auth error:', error);
        res.status(500).json({ error: 'Failed to join interview as guest' });
    }
});
app.post('/api/auth/tour-complete', requireAuth, async (req, res) => {
    try {
        await User_1.UserModel.findByIdAndUpdate(req.user.userId, { $set: { hasCompletedTour: true } });
        res.json({ success: true });
    }
    catch {
        res.status(500).json({ error: 'Failed to save tour state' });
    }
});
app.get('/api/rooms', requireAuth, requireNonGuest, async (req, res) => {
    try {
        const settings = await getSystemSettings();
        if (settings.maintenanceMode && !req.user.isAdmin) {
            res.status(503).json({ error: 'CoSync is currently in maintenance mode.', maintenanceMode: true });
            return;
        }
        const lowerEmail = req.user.email.trim().toLowerCase();
        const [allOwnedDocs, allSharedDocs, quotaInfo] = await Promise.all([
            Room_1.RoomModel.find({ createdBy: req.user.userId })
                .sort({ isPinned: -1, lastEditedAt: -1, updatedAt: -1 })
                .populate('createdBy', 'name'),
            Room_1.RoomModel.find({
                createdBy: { $ne: req.user.userId },
                invitedEmails: lowerEmail,
                isArchived: { $ne: true }
            })
                .sort({ lastEditedAt: -1, updatedAt: -1 })
                .populate('createdBy', 'name picture'),
            ensureUserReferralAndLimit(req.user.userId)
        ]);
        for (const r of allOwnedDocs) {
            if (!r.shareCode) {
                r.shareCode = createShareCode();
                Room_1.RoomModel.updateOne({ _id: r._id }, { $set: { shareCode: r.shareCode } }).catch(() => { });
            }
        }
        for (const r of allSharedDocs) {
            if (!r.shareCode) {
                r.shareCode = createShareCode();
                Room_1.RoomModel.updateOne({ _id: r._id }, { $set: { shareCode: r.shareCode } }).catch(() => { });
            }
        }
        const userRooms = allOwnedDocs.filter((r) => r.mode !== 'interview');
        const sharedRoomsDocs = allSharedDocs.filter((r) => r.mode !== 'interview');
        const ownedInterviews = allOwnedDocs.filter((r) => r.mode === 'interview');
        const joinedInterviewDocs = allSharedDocs.filter((r) => r.mode === 'interview');
        const allCollabEmails = Array.from(new Set([...allOwnedDocs, ...allSharedDocs]
            .flatMap((r) => (Array.isArray(r.invitedEmails) ? r.invitedEmails : []))
            .map((e) => String(e).trim().toLowerCase())
            .filter(Boolean)));
        const collabUsers = allCollabEmails.length > 0
            ? await User_1.UserModel.find({ email: { $in: allCollabEmails } }).select('email name picture').lean()
            : [];
        const collabMap = new Map();
        for (const u of collabUsers) {
            if (u.email) {
                collabMap.set(u.email.trim().toLowerCase(), {
                    name: u.name || u.email.split('@')[0] || 'Collaborator',
                    picture: u.picture || ''
                });
            }
        }
        const resolveRoomCollaborators = (invitedEmails) => (Array.isArray(invitedEmails) ? invitedEmails : [])
            .map((email) => {
            const clean = String(email).trim().toLowerCase();
            return collabMap.get(clean) || { name: clean.split('@')[0] || 'Collaborator', picture: '' };
        });
        const mappedOwned = userRooms.map((r) => ({
            ...formatRoomSummary(r),
            collaborators: resolveRoomCollaborators(r.invitedEmails)
        }));
        const totalStorageBytes = allOwnedDocs.reduce((sum, r) => sum + getRoomTotalBytes(r.files), 0);
        const mappedShared = sharedRoomsDocs.map((room) => {
            const ownerDoc = room.createdBy;
            return {
                ...formatRoomSummary(room),
                ownerName: ownerDoc?.name || 'Collaborator',
                ownerPicture: ownerDoc?.picture || '',
                sharedRole: room.shareRole === 'viewer' ? 'viewer' : 'editor',
                collaborators: resolveRoomCollaborators(room.invitedEmails)
            };
        });
        const mappedInterviews = ownedInterviews.map((r) => ({
            ...formatRoomSummary(r),
            collaborators: resolveRoomCollaborators(r.invitedEmails)
        }));
        const mappedJoinedInterviews = joinedInterviewDocs.map((room) => {
            const ownerDoc = room.createdBy;
            return {
                ...formatRoomSummary(room),
                ownerName: ownerDoc?.name || 'Interviewer',
                ownerPicture: ownerDoc?.picture || '',
                sharedRole: room.interview?.status === 'ended' || room.shareRole === 'viewer' ? 'viewer' : 'editor',
                collaborators: resolveRoomCollaborators(room.invitedEmails)
            };
        });
        res.json({
            rooms: mappedOwned,
            sharedRooms: mappedShared,
            interviews: mappedInterviews,
            joinedInterviews: mappedJoinedInterviews,
            totalStorageBytes,
            baseWorkspacesLimit: quotaInfo.limits.baseWorkspaceLimit,
            maxWorkspaces: quotaInfo.limit,
            totalStorageLimitBytes: quotaInfo.totalStorageLimitBytes,
            plusTotalStorageMb: quotaInfo.limits.plusTotalStorageMb,
            freeTotalStorageMb: quotaInfo.limits.freeTotalStorageMb,
            plan: quotaInfo.plan,
            isPlus: quotaInfo.isPlus,
            isAdmin: quotaInfo.isAdmin,
            extraWorkspaceSlots: quotaInfo.extraSlots,
            referralBonusWorkspaces: quotaInfo.bonus,
            maxReferralBonus: quotaInfo.limits.maxInviteBonus,
            referralCode: quotaInfo.referralCode,
            hasCompletedTour: quotaInfo.hasCompletedTour
        });
    }
    catch (error) {
        console.error('Error listing rooms:', error);
        res.status(500).json({ error: 'Failed to fetch workspaces' });
    }
});
app.get('/api/github/status', requireAuth, async (req, res) => {
    try {
        const user = await User_1.UserModel.findById(req.user.userId).select('githubUsername githubAccessToken');
        if (!user?.githubAccessToken) {
            res.json({
                connected: false,
                status: 'disconnected',
                needsReconnect: false,
                githubUsername: ''
            });
            return;
        }
        try {
            const ghRes = await fetch('https://api.github.com/user', {
                headers: {
                    Authorization: `Bearer ${user.githubAccessToken}`,
                    Accept: 'application/vnd.github+json',
                    'User-Agent': 'CoSync-App'
                },
                signal: AbortSignal.timeout(4500)
            });
            if (ghRes.status === 401) {
                res.json({
                    connected: false,
                    status: 'expired',
                    needsReconnect: true,
                    githubUsername: user.githubUsername || ''
                });
                return;
            }
            if (ghRes.ok) {
                const ghData = await ghRes.json().catch(() => ({}));
                const login = typeof ghData?.login === 'string' ? ghData.login : (user.githubUsername || '');
                if (login && login !== user.githubUsername) {
                    User_1.UserModel.updateOne({ _id: req.user.userId }, { $set: { githubUsername: login } }).catch(() => { });
                }
                res.json({
                    connected: true,
                    status: 'connected',
                    needsReconnect: false,
                    githubUsername: login
                });
                return;
            }
        }
        catch {
        }
        res.json({
            connected: true,
            status: 'connected',
            needsReconnect: false,
            githubUsername: user.githubUsername || ''
        });
    }
    catch (error) {
        console.error('GitHub status error:', error);
        res.status(500).json({ error: 'Failed to check GitHub status' });
    }
});
app.post('/api/github/connect', requireAuth, async (req, res) => {
    try {
        const { code } = req.body;
        if (!code) {
            res.status(400).json({ error: 'Missing GitHub authorization code' });
            return;
        }
        if (!GITHUB_CLIENT_ID || !GITHUB_CLIENT_SECRET) {
            res.status(500).json({ error: 'GitHub OAuth is not configured on the server' });
            return;
        }
        const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json'
            },
            body: JSON.stringify({
                client_id: GITHUB_CLIENT_ID,
                client_secret: GITHUB_CLIENT_SECRET,
                code
            })
        });
        const tokenData = await tokenRes.json();
        if (!tokenData.access_token) {
            res.status(400).json({ error: tokenData.error_description || 'Failed to exchange GitHub code' });
            return;
        }
        const ghUser = await githubFetch('https://api.github.com/user', tokenData.access_token);
        await User_1.UserModel.findByIdAndUpdate(req.user.userId, {
            $set: {
                githubAccessToken: tokenData.access_token,
                githubUsername: ghUser.login || ''
            }
        });
        res.json({
            connected: true,
            githubUsername: ghUser.login || ''
        });
    }
    catch (error) {
        console.error('GitHub connect error:', error);
        res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to connect GitHub' });
    }
});
app.post('/api/github/disconnect', requireAuth, async (req, res) => {
    try {
        await User_1.UserModel.findByIdAndUpdate(req.user.userId, {
            $set: { githubAccessToken: '', githubUsername: '' }
        });
        res.json({ connected: false });
    }
    catch (error) {
        console.error('GitHub disconnect error:', error);
        res.status(500).json({ error: 'Failed to disconnect GitHub' });
    }
});
app.get('/api/github/repos', requireAuth, async (req, res) => {
    try {
        const user = await User_1.UserModel.findById(req.user.userId).select('githubAccessToken');
        if (!user?.githubAccessToken) {
            res.status(400).json({ error: 'GitHub account is not connected', needsReconnect: true });
            return;
        }
        const firstPage = await githubFetch('https://api.github.com/user/repos?sort=updated&per_page=100&affiliation=owner,collaborator,organization_member', user.githubAccessToken);
        const allRepos = Array.isArray(firstPage) ? [...firstPage] : [];
        if (allRepos.length === 100) {
            const secondPage = await githubFetch('https://api.github.com/user/repos?sort=updated&per_page=100&page=2&affiliation=owner,collaborator,organization_member', user.githubAccessToken);
            if (Array.isArray(secondPage)) {
                allRepos.push(...secondPage);
            }
        }
        res.json({
            repos: allRepos.map((r) => ({
                id: r.id,
                fullName: r.full_name,
                name: r.name,
                defaultBranch: r.default_branch || 'main',
                private: Boolean(r.private)
            }))
        });
    }
    catch (error) {
        console.error('GitHub repos error:', error);
        if (error instanceof GithubApiError && error.status === 401) {
            res.status(401).json({
                error: 'GitHub authorization expired or was revoked. Please reconnect GitHub.',
                needsReconnect: true
            });
            return;
        }
        const status = error instanceof GithubApiError && error.status >= 400 && error.status < 600
            ? error.status
            : 500;
        res.status(status).json({ error: error instanceof Error ? error.message : 'Failed to fetch repositories' });
    }
});
app.get('/api/github/branches', requireAuth, async (req, res) => {
    try {
        const repo = typeof req.query.repo === 'string' ? req.query.repo.trim() : '';
        if (!repo) {
            res.status(400).json({ error: 'Repository is required' });
            return;
        }
        const user = await User_1.UserModel.findById(req.user.userId).select('githubAccessToken');
        if (!user?.githubAccessToken) {
            res.status(400).json({ error: 'GitHub account is not connected', needsReconnect: true });
            return;
        }
        const branches = await githubFetch(`https://api.github.com/repos/${repo}/branches?per_page=50`, user.githubAccessToken);
        res.json({
            branches: (Array.isArray(branches) ? branches : []).map((b) => b.name)
        });
    }
    catch (error) {
        console.error('GitHub branches error:', error);
        if (error instanceof GithubApiError && error.status === 401) {
            res.status(401).json({
                error: 'GitHub authorization expired or was revoked. Please reconnect GitHub.',
                needsReconnect: true
            });
            return;
        }
        const status = error instanceof GithubApiError && error.status >= 400 && error.status < 600
            ? error.status
            : 500;
        res.status(status).json({ error: error instanceof Error ? error.message : 'Failed to fetch branches' });
    }
});
app.post('/api/github/preview-import', requireAuth, async (req, res) => {
    try {
        const repoFullName = typeof req.body?.repoFullName === 'string' ? req.body.repoFullName.trim() : '';
        const branch = typeof req.body?.branch === 'string' && req.body.branch.trim() ? req.body.branch.trim() : 'main';
        if (!repoFullName) {
            res.status(400).json({ error: 'Repository is required' });
            return;
        }
        const [quotaInfo, user, existingRooms] = await Promise.all([
            ensureUserReferralAndLimit(req.user.userId),
            User_1.UserModel.findById(req.user.userId).select('githubAccessToken'),
            Room_1.RoomModel.find({ createdBy: req.user.userId }).select('files')
        ]);
        if (!user?.githubAccessToken) {
            res.status(400).json({ error: 'GitHub account is not connected' });
            return;
        }
        const usedBytes = existingRooms.reduce((sum, r) => sum + getRoomTotalBytes(r.files), 0);
        const remainingBytes = Math.max(0, quotaInfo.totalStorageLimitBytes - usedBytes);
        const totalLimitMb = Math.round(quotaInfo.totalStorageLimitBytes / (1024 * 1024));
        const treeData = await githubFetch(`https://api.github.com/repos/${repoFullName}/git/trees/${encodeURIComponent(branch)}?recursive=1`, user.githubAccessToken);
        const allItems = treeData.tree || [];
        let fileCount = 0;
        let totalBytes = 0;
        let skippedCount = 0;
        const skippedReasons = { ignoredPaths: 0, binaryFiles: 0, oversizedFiles: 0 };
        for (const item of allItems) {
            if (item.type === 'blob') {
                const skipReason = classifyGitHubSkipReason(item.path, item.size, quotaInfo.totalStorageLimitBytes);
                if (skipReason) {
                    skippedCount += 1;
                    skippedReasons[skipReason] += 1;
                }
                else {
                    fileCount += 1;
                    totalBytes += item.size || 0;
                }
            }
        }
        const exceedsLimit = totalBytes > remainingBytes;
        res.json({
            fileCount,
            totalBytes,
            skippedCount,
            skippedReasons,
            maxBytes: remainingBytes,
            exceedsLimit,
            limitReason: exceedsLimit
                ? (remainingBytes <= 0
                    ? `No storage remaining (${totalLimitMb} MB plan limit reached)`
                    : `Exceeds your remaining storage (${formatBytesServer(remainingBytes)} left)`)
                : ''
        });
    }
    catch (error) {
        console.error('GitHub preview error:', error);
        handleGithubRouteError(res, error, 'Failed to preview repository');
    }
});
app.post('/api/rooms/import-github', requireAuth, requireNonGuest, async (req, res) => {
    try {
        const [existingCount, quotaInfo, settings] = await Promise.all([
            Room_1.RoomModel.countDocuments({ createdBy: req.user.userId, mode: { $ne: 'interview' } }),
            ensureUserReferralAndLimit(req.user.userId),
            getSystemSettings()
        ]);
        if (settings.maintenanceMode && !quotaInfo.isAdmin) {
            res.status(503).json({ error: 'CoSync is currently in maintenance mode.', maintenanceMode: true });
            return;
        }
        if (settings.pauseRoomCreation && !quotaInfo.isAdmin) {
            res.status(403).json({ error: 'Creating new workspaces is temporarily paused.' });
            return;
        }
        if (!quotaInfo.isPlus && existingCount >= quotaInfo.limit) {
            res.status(403).json({ error: `Workspace limit reached. Maximum ${quotaInfo.limit} workspaces allowed.` });
            return;
        }
        const repoFullName = typeof req.body?.repoFullName === 'string' ? req.body.repoFullName.trim() : '';
        const branch = typeof req.body?.branch === 'string' && req.body.branch.trim() ? req.body.branch.trim() : 'main';
        const rawName = typeof req.body?.workspaceName === 'string' ? req.body.workspaceName.trim() : '';
        if (rawName && !WORKSPACE_NAME_REGEX.test(rawName)) {
            res.status(400).json({ error: 'Workspace name can only contain letters, numbers, spaces, hyphens, and underscores.' });
            return;
        }
        if (!repoFullName) {
            res.status(400).json({ error: 'Repository is required' });
            return;
        }
        const user = await User_1.UserModel.findById(req.user.userId).select('githubAccessToken');
        if (!user?.githubAccessToken) {
            res.status(400).json({ error: 'GitHub account is not connected' });
            return;
        }
        const refData = await githubFetch(`https://api.github.com/repos/${repoFullName}/git/ref/heads/${encodeURIComponent(branch)}`, user.githubAccessToken);
        const baseCommitSha = refData?.object?.sha || '';
        const treeData = await githubFetch(`https://api.github.com/repos/${repoFullName}/git/trees/${encodeURIComponent(branch)}?recursive=1`, user.githubAccessToken);
        const allItems = treeData.tree || [];
        const keptFolders = [];
        const keptBlobs = [];
        let skippedCount = 0;
        let totalBytes = 0;
        for (const item of allItems) {
            if (item.type === 'tree') {
                const parts = item.path.split('/');
                if (!parts.some((p) => IGNORED_EXACT_NAMES.has(p))) {
                    keptFolders.push({ path: item.path });
                }
            }
            else if (item.type === 'blob') {
                if (shouldSkipGitHubPath(item.path, item.size, quotaInfo.totalStorageLimitBytes)) {
                    skippedCount += 1;
                }
                else {
                    const itemSize = item.size || 0;
                    totalBytes += itemSize;
                    keptBlobs.push({ path: item.path, sha: item.sha, size: itemSize });
                }
            }
        }
        const importLimitErr = await checkWorkspaceImportLimits(req.user.userId, null, totalBytes, quotaInfo.isPlus, quotaInfo.limits);
        if (importLimitErr) {
            res.status(413).json({ error: importLimitErr });
            return;
        }
        const importedFiles = [];
        for (const folder of keptFolders) {
            const hasChildFile = keptBlobs.some((b) => b.path.startsWith(`${folder.path}/`));
            if (hasChildFile) {
                importedFiles.push({
                    id: crypto_1.default.randomUUID(),
                    name: folder.path,
                    type: 'folder',
                    language: 'text',
                    content: ''
                });
            }
        }
        const batchSize = 10;
        for (let i = 0; i < keptBlobs.length; i += batchSize) {
            const batch = keptBlobs.slice(i, i + batchSize);
            const results = await Promise.all(batch.map(async (blob) => {
                const blobData = await githubFetch(`https://api.github.com/repos/${repoFullName}/git/blobs/${blob.sha}`, user.githubAccessToken);
                const content = blobData.encoding === 'base64'
                    ? Buffer.from(blobData.content || '', 'base64').toString('utf8')
                    : (blobData.content || '');
                return {
                    id: crypto_1.default.randomUUID(),
                    name: blob.path,
                    type: 'file',
                    language: detectLanguage(blob.path),
                    content
                };
            }));
            importedFiles.push(...results);
        }
        const fallbackName = (repoFullName.split('/')[1] || repoFullName).replace(/[^a-zA-Z0-9-_ ]/g, '-').slice(0, 40) || 'Imported Workspace';
        const workspaceName = rawName ? rawName.slice(0, 40) : fallbackName;
        const roomId = crypto_1.default.randomUUID();
        const shareCode = createShareCode();
        const room = await Room_1.RoomModel.create({
            roomId,
            shareCode,
            name: workspaceName,
            createdBy: req.user.userId,
            githubRepo: repoFullName,
            githubBranch: branch,
            githubBaseCommitSha: baseCommitSha,
            lastEditedAt: new Date(),
            files: importedFiles
        });
        await recordAuditLog(req.user, 'workspace_import_github', 'workspace', room.roomId, room.name, `Imported ${repoFullName}@${branch} (${keptBlobs.length} files, ${formatBytesServer(totalBytes)})`);
        res.status(201).json({
            room: formatRoomSummary(room),
            totalBytes,
            skippedCount
        });
    }
    catch (error) {
        console.error('GitHub import error:', error);
        handleGithubRouteError(res, error, 'Failed to import repository');
    }
});
app.get('/api/room/:roomId/git-status', requireAuth, async (req, res) => {
    try {
        const roomId = Array.isArray(req.params.roomId) ? req.params.roomId[0] : req.params.roomId;
        const room = await Room_1.RoomModel.findOne({ roomId });
        if (!room) {
            res.status(404).json({ error: 'Workspace not found' });
            return;
        }
        const access = getUserRoomAccess(room, req.user);
        if (!access.allowed) {
            res.status(403).json({ error: 'Access denied' });
            return;
        }
        if (!room.githubRepo) {
            res.status(400).json({ error: 'Not linked to GitHub' });
            return;
        }
        const user = await User_1.UserModel.findById(req.user.userId).select('githubAccessToken');
        if (!user?.githubAccessToken) {
            res.status(401).json({
                error: 'GitHub account is not connected. Reconnect GitHub to sync changes.',
                needsReconnect: true
            });
            return;
        }
        const repo = room.githubRepo;
        const branch = room.githubBranch || 'main';
        const token = user.githubAccessToken;
        const [refData, treeData, commitsData] = await Promise.all([
            githubFetch(`https://api.github.com/repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`, token),
            githubFetch(`https://api.github.com/repos/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`, token),
            githubFetch(`https://api.github.com/repos/${repo}/commits?sha=${encodeURIComponent(branch)}&per_page=5`, token)
        ]);
        const remoteHeadSha = refData?.object?.sha || '';
        const remoteBehind = Boolean(room.githubBaseCommitSha && remoteHeadSha && room.githubBaseCommitSha !== remoteHeadSha);
        const remoteBlobMap = new Map();
        for (const item of (treeData.tree || [])) {
            if (item.type === 'blob') {
                remoteBlobMap.set(item.path, item.sha);
            }
        }
        const localEditable = room.files.filter((f) => f.type !== 'folder');
        const changedItems = [];
        for (const file of localEditable) {
            const remoteSha = remoteBlobMap.get(file.name);
            if (!remoteSha) {
                changedItems.push({ path: file.name, status: 'added', content: file.content || '' });
            }
            else {
                const localSha = computeGitBlobSha(file.content || '');
                if (localSha !== remoteSha) {
                    changedItems.push({ path: file.name, status: 'modified', remoteSha, content: file.content || '' });
                }
            }
        }
        const changedFiles = await Promise.all(changedItems.slice(0, 15).map(async (item) => {
            if (item.status === 'added') {
                const lines = item.content ? item.content.split('\n') : [];
                return {
                    path: item.path,
                    status: item.status,
                    additions: lines.length,
                    deletions: 0,
                    diffPreview: lines.slice(0, 12).map((l) => `+ ${l}`)
                };
            }
            try {
                const blob = await githubFetch(`https://api.github.com/repos/${repo}/git/blobs/${item.remoteSha}`, token);
                const remoteContent = blob.encoding === 'base64'
                    ? Buffer.from(blob.content || '', 'base64').toString('utf8')
                    : (blob.content || '');
                const diff = computeSimpleLineDiff(remoteContent, item.content);
                return {
                    path: item.path,
                    status: item.status,
                    additions: diff.additions,
                    deletions: diff.deletions,
                    diffPreview: diff.preview
                };
            }
            catch {
                return {
                    path: item.path,
                    status: item.status,
                    additions: 0,
                    deletions: 0,
                    diffPreview: []
                };
            }
        }));
        const commits = (Array.isArray(commitsData) ? commitsData : []).map((c) => ({
            sha: c.sha.slice(0, 7),
            message: (c.commit?.message || '').split('\n')[0],
            author: c.commit?.author?.name || 'Unknown',
            date: c.commit?.author?.date || '',
            url: c.html_url
        }));
        res.json({
            repo,
            branch,
            remoteHeadSha,
            remoteBehind,
            changedCount: changedItems.length,
            changedFiles,
            commits
        });
    }
    catch (error) {
        console.error('Git status error:', error);
        handleGithubRouteError(res, error, 'Failed to load git status');
    }
});
app.post('/api/room/:roomId/pull-github', requireAuth, async (req, res) => {
    try {
        const roomId = Array.isArray(req.params.roomId) ? req.params.roomId[0] : req.params.roomId;
        const room = await Room_1.RoomModel.findOne({ roomId });
        if (!room) {
            res.status(404).json({ error: 'Workspace not found' });
            return;
        }
        const access = getUserRoomAccess(room, req.user);
        if (!access.allowed || access.role !== 'editor') {
            res.status(403).json({ error: 'Only editors can pull changes' });
            return;
        }
        if (!room.githubRepo) {
            res.status(400).json({ error: 'Not linked to GitHub' });
            return;
        }
        const user = await User_1.UserModel.findById(req.user.userId).select('githubAccessToken');
        if (!user?.githubAccessToken) {
            res.status(401).json({
                error: 'GitHub account is not connected. Reconnect GitHub to sync changes.',
                needsReconnect: true
            });
            return;
        }
        const branch = typeof req.body?.branch === 'string' && req.body.branch.trim()
            ? req.body.branch.trim()
            : (room.githubBranch || 'main');
        const refData = await githubFetch(`https://api.github.com/repos/${room.githubRepo}/git/ref/heads/${encodeURIComponent(branch)}`, user.githubAccessToken);
        const treeData = await githubFetch(`https://api.github.com/repos/${room.githubRepo}/git/trees/${encodeURIComponent(branch)}?recursive=1`, user.githubAccessToken);
        const quotaInfo = await ensureUserReferralAndLimit(req.user.userId);
        const allItems = treeData.tree || [];
        const keptFolders = [];
        const keptBlobs = [];
        let totalBytes = 0;
        for (const item of allItems) {
            if (item.type === 'tree') {
                if (!item.path.split('/').some((p) => IGNORED_EXACT_NAMES.has(p))) {
                    keptFolders.push({ path: item.path });
                }
            }
            else if (item.type === 'blob' && !shouldSkipGitHubPath(item.path, item.size, quotaInfo.totalStorageLimitBytes)) {
                const itemSize = item.size || 0;
                totalBytes += itemSize;
                keptBlobs.push({ path: item.path, sha: item.sha, size: itemSize });
            }
        }
        const pullLimitErr = await checkWorkspaceImportLimits(req.user.userId, roomId, totalBytes, quotaInfo.isPlus, quotaInfo.limits);
        if (pullLimitErr) {
            res.status(413).json({ error: pullLimitErr });
            return;
        }
        const pulledFiles = [];
        for (const folder of keptFolders) {
            if (keptBlobs.some((b) => b.path.startsWith(`${folder.path}/`))) {
                pulledFiles.push({
                    id: crypto_1.default.randomUUID(),
                    name: folder.path,
                    type: 'folder',
                    language: 'text',
                    content: ''
                });
            }
        }
        const batchSize = 10;
        for (let i = 0; i < keptBlobs.length; i += batchSize) {
            const batch = keptBlobs.slice(i, i + batchSize);
            const results = await Promise.all(batch.map(async (blob) => {
                const blobData = await githubFetch(`https://api.github.com/repos/${room.githubRepo}/git/blobs/${blob.sha}`, user.githubAccessToken);
                const content = blobData.encoding === 'base64'
                    ? Buffer.from(blobData.content || '', 'base64').toString('utf8')
                    : (blobData.content || '');
                return {
                    id: crypto_1.default.randomUUID(),
                    name: blob.path,
                    type: 'file',
                    language: detectLanguage(blob.path),
                    content
                };
            }));
            pulledFiles.push(...results);
        }
        room.githubBranch = branch;
        room.githubBaseCommitSha = refData?.object?.sha || '';
        room.lastEditedAt = new Date();
        room.set('files', pulledFiles);
        await room.save();
        broadcastFilesSync(roomId, room.files);
        res.json({ files: room.files, branch });
    }
    catch (error) {
        console.error('Git pull error:', error);
        handleGithubRouteError(res, error, 'Failed to pull from GitHub');
    }
});
app.post('/api/room/:roomId/push-github', requireAuth, async (req, res) => {
    try {
        const roomId = Array.isArray(req.params.roomId) ? req.params.roomId[0] : req.params.roomId;
        const commitMessage = typeof req.body?.commitMessage === 'string' ? req.body.commitMessage.trim() : '';
        if (!commitMessage) {
            res.status(400).json({ error: 'Commit message is required' });
            return;
        }
        const room = await Room_1.RoomModel.findOne({ roomId });
        if (!room) {
            res.status(404).json({ error: 'Workspace not found' });
            return;
        }
        const access = getUserRoomAccess(room, req.user);
        if (!access.allowed || access.role !== 'editor') {
            res.status(403).json({ error: 'Only editors can push to GitHub' });
            return;
        }
        if (!room.githubRepo) {
            res.status(400).json({ error: 'This workspace is not linked to a GitHub repository' });
            return;
        }
        const user = await User_1.UserModel.findById(req.user.userId).select('githubAccessToken');
        if (!user?.githubAccessToken) {
            res.status(401).json({ error: 'Reconnect GitHub from the Dashboard before pushing commits.', needsReconnect: true });
            return;
        }
        const repo = room.githubRepo;
        const branch = room.githubBranch || 'main';
        const token = user.githubAccessToken;
        const refData = await githubFetch(`https://api.github.com/repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`, token);
        const latestCommitSha = refData.object.sha;
        const [commitData, remoteTreeData] = await Promise.all([
            githubFetch(`https://api.github.com/repos/${repo}/git/commits/${latestCommitSha}`, token),
            githubFetch(`https://api.github.com/repos/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`, token)
        ]);
        const baseTreeSha = commitData.tree.sha;
        const editableFiles = room.files.filter((f) => f.type !== 'folder');
        if (editableFiles.length === 0) {
            res.status(400).json({ error: 'No files to push' });
            return;
        }
        const remoteBlobMap = new Map();
        for (const item of (remoteTreeData.tree || [])) {
            if (item.type === 'blob') {
                remoteBlobMap.set(item.path, item.sha);
            }
        }
        const hasChanges = editableFiles.some((file) => {
            const remoteSha = remoteBlobMap.get(file.name);
            if (!remoteSha)
                return true;
            return computeGitBlobSha(file.content || '') !== remoteSha;
        });
        if (!hasChanges) {
            res.status(400).json({ error: 'No changes to push' });
            return;
        }
        const treeEntries = [];
        const batchSize = 10;
        for (let i = 0; i < editableFiles.length; i += batchSize) {
            const batch = editableFiles.slice(i, i + batchSize);
            const blobs = await Promise.all(batch.map(async (file) => {
                const blob = await githubFetch(`https://api.github.com/repos/${repo}/git/blobs`, token, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ content: file.content || '', encoding: 'utf-8' })
                });
                return {
                    path: file.name,
                    mode: '100644',
                    type: 'blob',
                    sha: blob.sha
                };
            }));
            treeEntries.push(...blobs);
        }
        const newTree = await githubFetch(`https://api.github.com/repos/${repo}/git/trees`, token, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                base_tree: baseTreeSha,
                tree: treeEntries
            })
        });
        const newCommit = await githubFetch(`https://api.github.com/repos/${repo}/git/commits`, token, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                message: commitMessage,
                tree: newTree.sha,
                parents: [latestCommitSha]
            })
        });
        await githubFetch(`https://api.github.com/repos/${repo}/git/refs/heads/${encodeURIComponent(branch)}`, token, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sha: newCommit.sha })
        });
        room.githubBaseCommitSha = newCommit.sha;
        await room.save();
        res.json({
            success: true,
            commitSha: newCommit.sha,
            commitUrl: `https://github.com/${repo}/commit/${newCommit.sha}`
        });
    }
    catch (error) {
        console.error('GitHub push error:', error);
        handleGithubRouteError(res, error, 'Failed to push to GitHub');
    }
});
app.post('/api/rooms/sample', requireAuth, requireNonGuest, async (req, res) => {
    try {
        const [existingCount, quotaInfo, settings] = await Promise.all([
            Room_1.RoomModel.countDocuments({ createdBy: req.user.userId, mode: { $ne: 'interview' } }),
            ensureUserReferralAndLimit(req.user.userId),
            getSystemSettings()
        ]);
        if (settings.maintenanceMode && !quotaInfo.isAdmin) {
            res.status(503).json({ error: 'CoSync is currently in maintenance mode.', maintenanceMode: true });
            return;
        }
        if (settings.pauseRoomCreation && !quotaInfo.isAdmin) {
            res.status(403).json({ error: 'Creating new workspaces is temporarily paused.' });
            return;
        }
        if (!quotaInfo.isPlus && existingCount >= quotaInfo.limit) {
            res.status(403).json({ error: `Workspace limit reached. Maximum ${quotaInfo.limit} workspaces allowed.` });
            return;
        }
        const room = await Room_1.RoomModel.create({
            roomId: crypto_1.default.randomUUID(),
            shareCode: createShareCode(),
            name: 'Try editing with a friend',
            createdBy: req.user.userId,
            isSample: true,
            lastEditedAt: new Date(),
            files: SAMPLE_WORKSPACE_FILES.map((f) => ({
                id: crypto_1.default.randomUUID(),
                name: f.name,
                type: f.type,
                language: f.language,
                content: f.content
            }))
        });
        await recordAuditLog(req.user, 'workspace_sample', 'workspace', room.roomId, room.name, 'Created collaborative sample workspace');
        res.status(201).json({ room: formatRoomSummary(room) });
    }
    catch (error) {
        console.error('Error creating sample room:', error);
        res.status(500).json({ error: 'Failed to create sample workspace' });
    }
});
app.post('/api/rooms', requireAuth, requireNonGuest, async (req, res) => {
    try {
        const [existingCount, quotaInfo, settings] = await Promise.all([
            Room_1.RoomModel.countDocuments({ createdBy: req.user.userId, mode: { $ne: 'interview' } }),
            ensureUserReferralAndLimit(req.user.userId),
            getSystemSettings()
        ]);
        if (settings.maintenanceMode && !quotaInfo.isAdmin) {
            res.status(503).json({ error: 'CoSync is currently in maintenance mode.', maintenanceMode: true });
            return;
        }
        if (settings.pauseRoomCreation && !quotaInfo.isAdmin) {
            res.status(403).json({ error: 'Creating new workspaces is temporarily paused.' });
            return;
        }
        if (!quotaInfo.isPlus && existingCount >= quotaInfo.limit) {
            res.status(403).json({ error: `Workspace limit reached. Maximum ${quotaInfo.limit} workspaces allowed.` });
            return;
        }
        const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
        if (!rawName) {
            res.status(400).json({ error: 'Workspace name is required.' });
            return;
        }
        if (!WORKSPACE_NAME_REGEX.test(rawName)) {
            res.status(400).json({ error: 'Workspace name can only contain letters, numbers, spaces, hyphens, and underscores.' });
            return;
        }
        const incomingFiles = Array.isArray(req.body?.files) ? req.body.files : [];
        const sanitizedFiles = [];
        let totalBytes = 0;
        for (const item of incomingFiles) {
            if (!item || typeof item.name !== 'string')
                continue;
            const cleanPath = item.name.trim().replace(/^\/+|\/+$/g, '');
            if (!cleanPath)
                continue;
            const itemType = item.type === 'folder' ? 'folder' : 'file';
            const content = itemType === 'folder' || typeof item.content !== 'string' ? '' : item.content;
            if (itemType === 'file') {
                totalBytes += Buffer.byteLength(content, 'utf8');
            }
            sanitizedFiles.push({
                id: crypto_1.default.randomUUID(),
                name: cleanPath,
                type: itemType,
                language: itemType === 'folder' ? 'text' : detectLanguage(cleanPath),
                content
            });
        }
        const createLimitErr = await checkWorkspaceImportLimits(req.user.userId, null, totalBytes, quotaInfo.isPlus, quotaInfo.limits);
        if (createLimitErr) {
            res.status(413).json({ error: createLimitErr });
            return;
        }
        const roomId = crypto_1.default.randomUUID();
        const room = await Room_1.RoomModel.create({
            roomId,
            shareCode: createShareCode(),
            name: rawName,
            createdBy: req.user.userId,
            lastEditedAt: new Date(),
            files: sanitizedFiles
        });
        const isZip = req.body?.source === 'zip';
        await recordAuditLog(req.user, isZip ? 'workspace_import_zip' : 'workspace_create', 'workspace', room.roomId, room.name, isZip
            ? `Uploaded ZIP archive (${sanitizedFiles.filter(f => f.type !== 'folder').length} files, ${formatBytesServer(totalBytes)})`
            : `Created workspace (${sanitizedFiles.filter(f => f.type !== 'folder').length} files)`);
        res.status(201).json({
            room: formatRoomSummary(room)
        });
    }
    catch (error) {
        console.error('Error creating room:', error);
        res.status(500).json({ error: 'Failed to create workspace' });
    }
});
app.post('/api/rooms/:roomId/duplicate', requireAuth, requireNonGuest, async (req, res) => {
    try {
        const [existingCount, quotaInfo, settings] = await Promise.all([
            Room_1.RoomModel.countDocuments({ createdBy: req.user.userId, mode: { $ne: 'interview' } }),
            ensureUserReferralAndLimit(req.user.userId),
            getSystemSettings()
        ]);
        if (settings.maintenanceMode && !quotaInfo.isAdmin) {
            res.status(503).json({ error: 'CoSync is currently in maintenance mode.', maintenanceMode: true });
            return;
        }
        if (settings.pauseRoomCreation && !quotaInfo.isAdmin) {
            res.status(403).json({ error: 'Creating new workspaces is temporarily paused.' });
            return;
        }
        if (!quotaInfo.isPlus && existingCount >= quotaInfo.limit) {
            res.status(403).json({ error: `Workspace limit reached. Maximum ${quotaInfo.limit} workspaces allowed.` });
            return;
        }
        const roomId = Array.isArray(req.params.roomId) ? req.params.roomId[0] : req.params.roomId;
        const source = await Room_1.RoomModel.findOne({ roomId, createdBy: req.user.userId });
        if (!source) {
            res.status(404).json({ error: 'Workspace not found' });
            return;
        }
        const dupLimitErr = await checkWorkspaceImportLimits(req.user.userId, null, getRoomTotalBytes(source.files), quotaInfo.isPlus, quotaInfo.limits);
        if (dupLimitErr) {
            res.status(413).json({ error: dupLimitErr });
            return;
        }
        const copyName = `${source.name} copy`.slice(0, 40);
        const clonedFiles = source.files.map((f) => ({
            id: crypto_1.default.randomUUID(),
            name: f.name,
            type: f.type,
            language: f.language,
            content: f.content
        }));
        const copyRoom = await Room_1.RoomModel.create({
            roomId: crypto_1.default.randomUUID(),
            shareCode: createShareCode(),
            name: copyName,
            createdBy: req.user.userId,
            githubRepo: source.githubRepo,
            githubBranch: source.githubBranch,
            githubBaseCommitSha: source.githubBaseCommitSha,
            lastEditedAt: new Date(),
            files: clonedFiles
        });
        await recordAuditLog(req.user, 'workspace_create', 'workspace', copyRoom.roomId, copyRoom.name, `Duplicated from "${source.name}"`);
        res.status(201).json({ room: formatRoomSummary(copyRoom) });
    }
    catch (error) {
        console.error('Error duplicating room:', error);
        res.status(500).json({ error: 'Failed to duplicate workspace' });
    }
});
app.patch('/api/rooms/:roomId', requireAuth, async (req, res) => {
    try {
        const roomId = Array.isArray(req.params.roomId) ? req.params.roomId[0] : req.params.roomId;
        const updates = {};
        if (req.body?.name !== undefined) {
            const rawName = typeof req.body.name === 'string' ? req.body.name.trim() : '';
            if (!rawName) {
                res.status(400).json({ error: 'Workspace name is required' });
                return;
            }
            if (!WORKSPACE_NAME_REGEX.test(rawName)) {
                res.status(400).json({ error: 'Workspace name can only contain letters, numbers, spaces, hyphens, and underscores.' });
                return;
            }
            updates.name = rawName;
            updates.lastEditedAt = new Date();
        }
        if (typeof req.body?.isPinned === 'boolean') {
            updates.isPinned = req.body.isPinned;
        }
        if (typeof req.body?.isArchived === 'boolean') {
            updates.isArchived = req.body.isArchived;
        }
        if (req.body?.shareVisibility === 'signed-in' || req.body?.shareVisibility === 'invited') {
            updates.shareVisibility = req.body.shareVisibility;
        }
        if (req.body?.shareRole === 'editor' || req.body?.shareRole === 'viewer') {
            updates.shareRole = req.body.shareRole;
        }
        if (Array.isArray(req.body?.invitedEmails)) {
            updates.invitedEmails = req.body.invitedEmails
                .filter((e) => typeof e === 'string' && e.trim().includes('@'))
                .map((e) => e.trim().toLowerCase());
        }
        const updated = await Room_1.RoomModel.findOneAndUpdate({ roomId, createdBy: req.user.userId }, { $set: updates }, { new: true });
        if (!updated) {
            res.status(404).json({ error: 'Workspace not found or unauthorized' });
            return;
        }
        res.json({
            room: formatRoomSummary(updated),
            shareCode: updated.shareCode || updated.roomId,
            shareVisibility: updated.shareVisibility,
            shareRole: updated.shareRole,
            invitedEmails: updated.invitedEmails
        });
    }
    catch (error) {
        console.error('Error updating room:', error);
        res.status(500).json({ error: 'Failed to update workspace' });
    }
});
app.post('/api/room/:roomId/regenerate-link', requireAuth, async (req, res) => {
    try {
        const roomId = Array.isArray(req.params.roomId) ? req.params.roomId[0] : req.params.roomId;
        const room = await Room_1.RoomModel.findOne({ roomId, createdBy: req.user.userId });
        if (!room) {
            res.status(404).json({ error: 'Only the workspace owner can reset the invite link' });
            return;
        }
        const newShareCode = createShareCode();
        room.shareCode = newShareCode;
        await room.save();
        await recordAuditLog(req.user, 'share_link_reset', 'workspace', room.roomId, room.name || 'Untitled Workspace', 'Rotated invite link code');
        res.json({ shareCode: newShareCode, roomId: room.roomId });
    }
    catch (error) {
        console.error('Error regenerating link:', error);
        res.status(500).json({ error: 'Failed to reset invite link' });
    }
});
app.get('/api/join/:code', requireAuth, async (req, res) => {
    try {
        const settings = await getSystemSettings();
        if (settings.maintenanceMode && !req.user.isAdmin) {
            res.status(503).json({ error: 'CoSync is currently in maintenance mode.', maintenanceMode: true });
            return;
        }
        const rawCode = Array.isArray(req.params.code) ? req.params.code[0] : req.params.code;
        const code = (rawCode || '').trim();
        if (!code) {
            res.status(404).json({ error: 'Invalid invite link' });
            return;
        }
        const room = await Room_1.RoomModel.findOne({ $or: [{ shareCode: code }, { roomId: code }] });
        if (!room) {
            res.status(404).json({ error: 'Workspace not found or invite link revoked.' });
            return;
        }
        const access = getUserRoomAccess(room, req.user);
        if (!access.allowed) {
            res.status(403).json({ error: 'You do not have access to this workspace. Ask the owner to invite your email.' });
            return;
        }
        if (!room.shareCode) {
            room.shareCode = createShareCode();
            await room.save().catch(() => { });
        }
        if (room.mode === 'interview' &&
            !access.isOwner &&
            !access.isAdminView &&
            !req.user.isGuest &&
            req.user.email) {
            const lowerEmail = req.user.email.trim().toLowerCase();
            if (!(room.invitedEmails || []).includes(lowerEmail)) {
                Room_1.RoomModel.updateOne({ _id: room._id }, { $addToSet: { invitedEmails: lowerEmail } }).catch(() => { });
            }
        }
        res.json({
            roomId: room.roomId,
            shareCode: room.shareCode,
            name: room.name || 'Untitled Workspace',
            mode: room.mode === 'interview' ? 'interview' : 'workspace'
        });
    }
    catch (error) {
        console.error('Error resolving invite code:', error);
        res.status(500).json({ error: 'Failed to resolve invite link' });
    }
});
app.delete('/api/rooms/:roomId', requireAuth, async (req, res) => {
    try {
        const roomId = Array.isArray(req.params.roomId) ? req.params.roomId[0] : req.params.roomId;
        const deleted = await Room_1.RoomModel.findOneAndDelete({
            roomId,
            createdBy: req.user.userId
        });
        if (!deleted) {
            res.status(404).json({ error: 'Workspace not found or unauthorized' });
            return;
        }
        if (deleted.mode === 'interview') {
            InterviewEvaluation_1.InterviewEvaluationModel.deleteOne({ roomId }).catch(() => { });
        }
        await recordAuditLog(req.user, 'workspace_delete', 'workspace', deleted.roomId, deleted.name || 'Untitled Workspace', 'Workspace deleted by owner');
        res.json({ success: true });
    }
    catch (error) {
        console.error('Error deleting room:', error);
        res.status(500).json({ error: 'Failed to delete workspace' });
    }
});
app.get('/api/room/:roomId', requireAuth, async (req, res) => {
    try {
        const settings = await getSystemSettings();
        if (settings.maintenanceMode && !req.user.isAdmin) {
            res.status(503).json({ error: 'CoSync is currently in maintenance mode.', maintenanceMode: true });
            return;
        }
        const rawId = Array.isArray(req.params.roomId) ? req.params.roomId[0] : req.params.roomId;
        const room = await Room_1.RoomModel.findOne({ $or: [{ roomId: rawId }, { shareCode: rawId }] }).populate('createdBy', 'name');
        if (!room) {
            res.status(404).json({ error: 'Workspace not found or you do not have access.' });
            return;
        }
        const access = getUserRoomAccess(room, req.user);
        if (!access.allowed) {
            res.status(403).json({ error: 'You do not have access to this workspace. Ask the owner to invite your email.' });
            return;
        }
        let needsSave = false;
        if (!room.shareCode) {
            room.shareCode = createShareCode();
            needsSave = true;
        }
        if (!access.isAdminView) {
            room.lastOpenedByName = req.user.name;
            room.lastOpenedAt = new Date();
            needsSave = true;
        }
        if (needsSave) {
            await room.save().catch(() => { });
        }
        if (access.isAdminView && req.query.adminView === '1') {
            await recordAuditLog(req.user, 'admin_inspect_workspace', 'workspace', room.roomId, room.name || 'Untitled Workspace', 'Opened workspace in read-only admin view');
        }
        const ownerDoc = room.createdBy;
        const isInterview = room.mode === 'interview';
        const admittedList = Array.isArray(room.interview?.admittedUserIds) ? room.interview.admittedUserIds : [];
        const needsLobbyGate = isInterview &&
            !access.isOwner &&
            !access.isAdminView &&
            Boolean(room.interview?.requireLobby) &&
            room.interview?.status !== 'ended' &&
            !admittedList.includes(req.user.userId);
        const formattedInterview = isInterview ? formatInterviewSummary(room.interview) : undefined;
        if (needsLobbyGate && formattedInterview) {
            res.json({
                roomId: room.roomId,
                shareCode: room.shareCode,
                name: room.name,
                mode: 'interview',
                ownerName: ownerDoc?.name || 'Interviewer',
                githubRepo: '',
                githubBranch: '',
                files: [],
                isOwner: false,
                isAdminView: false,
                userRole: 'viewer',
                shareVisibility: room.shareVisibility || 'invited',
                shareRole: room.shareRole || 'viewer',
                invitedEmails: [],
                lobbyStatus: 'waiting',
                interview: {
                    ...formattedInterview,
                    promptMarkdown: ''
                }
            });
            return;
        }
        res.json({
            roomId: room.roomId,
            shareCode: room.shareCode,
            name: room.name,
            mode: isInterview ? 'interview' : 'workspace',
            ownerName: ownerDoc?.name || 'Workspace owner',
            githubRepo: room.githubRepo,
            githubBranch: room.githubBranch,
            files: room.files,
            isOwner: access.isOwner,
            isAdminView: access.isAdminView,
            userRole: access.role,
            shareVisibility: room.shareVisibility || 'invited',
            shareRole: room.shareRole || 'viewer',
            invitedEmails: access.isOwner ? (room.invitedEmails || []) : [],
            ...(isInterview ? { lobbyStatus: 'admitted', interview: formattedInterview } : {})
        });
    }
    catch (error) {
        console.error('Error fetching room:', error);
        res.status(500).json({ error: 'Failed to fetch room data' });
    }
});
app.post('/api/room/:roomId/files', requireAuth, async (req, res) => {
    try {
        const roomId = Array.isArray(req.params.roomId) ? req.params.roomId[0] : req.params.roomId;
        const rawName = typeof req.body?.name === 'string' ? req.body.name.trim().replace(/^\/+|\/+$/g, '') : '';
        const itemType = req.body?.type === 'folder' ? 'folder' : 'file';
        if (!rawName) {
            res.status(400).json({ error: 'Name is required' });
            return;
        }
        const room = await Room_1.RoomModel.findOne({ roomId });
        if (!room) {
            res.status(404).json({ error: 'Workspace not found' });
            return;
        }
        const access = getUserRoomAccess(room, req.user);
        if (!access.allowed || access.role !== 'editor') {
            res.status(403).json({ error: 'You have view-only access in this workspace' });
            return;
        }
        const duplicate = room.files.some((f) => f.name.toLowerCase() === rawName.toLowerCase() && f.type === itemType);
        if (duplicate) {
            res.status(409).json({ error: `A ${itemType} named "${rawName}" already exists` });
            return;
        }
        const initialContent = itemType === 'folder' || typeof req.body?.content !== 'string' ? '' : req.body.content;
        const fileBytes = Buffer.byteLength(initialContent, 'utf8');
        const nextTotalBytes = getRoomTotalBytes(room.files) + fileBytes;
        const ownerId = getRoomCreatorId(room.createdBy) || req.user.userId;
        const ownerQuota = await ensureUserReferralAndLimit(ownerId);
        const fileLimitErr = await checkWorkspaceImportLimits(ownerId, roomId, nextTotalBytes, ownerQuota.isPlus, ownerQuota.limits);
        if (fileLimitErr) {
            res.status(413).json({ error: fileLimitErr });
            return;
        }
        const newItem = {
            id: crypto_1.default.randomUUID(),
            name: rawName,
            type: itemType,
            language: itemType === 'folder' ? 'text' : detectLanguage(rawName),
            content: initialContent
        };
        room.files.push(newItem);
        room.lastEditedAt = new Date();
        await room.save();
        broadcastFilesSync(roomId, room.files);
        res.status(201).json({ item: newItem, files: room.files });
    }
    catch (error) {
        console.error('Error creating file/folder:', error);
        res.status(500).json({ error: 'Failed to create item' });
    }
});
app.patch('/api/room/:roomId/files/:fileId', requireAuth, async (req, res) => {
    try {
        const roomId = Array.isArray(req.params.roomId) ? req.params.roomId[0] : req.params.roomId;
        const fileId = Array.isArray(req.params.fileId) ? req.params.fileId[0] : req.params.fileId;
        const rawName = typeof req.body?.name === 'string' ? req.body.name.trim().replace(/^\/+|\/+$/g, '') : '';
        if (!rawName) {
            res.status(400).json({ error: 'Name is required' });
            return;
        }
        const room = await Room_1.RoomModel.findOne({ roomId });
        if (!room) {
            res.status(404).json({ error: 'Workspace not found' });
            return;
        }
        const access = getUserRoomAccess(room, req.user);
        if (!access.allowed || access.role !== 'editor') {
            res.status(403).json({ error: 'You have view-only access in this workspace' });
            return;
        }
        const target = room.files.find((f) => f.id === fileId);
        if (!target) {
            res.status(404).json({ error: 'Item not found' });
            return;
        }
        const duplicate = room.files.some((f) => f.id !== fileId && f.type === target.type && f.name.toLowerCase() === rawName.toLowerCase());
        if (duplicate) {
            res.status(409).json({ error: `A ${target.type} named "${rawName}" already exists` });
            return;
        }
        if (target.type === 'folder') {
            const oldPrefix = `${target.name}/`;
            const newPrefix = `${rawName}/`;
            room.files.forEach((f) => {
                if (f.id === fileId) {
                    f.name = rawName;
                }
                else if (f.name.startsWith(oldPrefix)) {
                    f.name = `${newPrefix}${f.name.slice(oldPrefix.length)}`;
                }
            });
        }
        else {
            target.name = rawName;
            target.language = detectLanguage(rawName);
        }
        room.lastEditedAt = new Date();
        await room.save();
        broadcastFilesSync(roomId, room.files);
        res.json({ files: room.files });
    }
    catch (error) {
        console.error('Error renaming file/folder:', error);
        res.status(500).json({ error: 'Failed to rename item' });
    }
});
app.put('/api/room/:roomId/files/bulk-replace', requireAuth, async (req, res) => {
    try {
        const roomId = Array.isArray(req.params.roomId) ? req.params.roomId[0] : req.params.roomId;
        const updates = Array.isArray(req.body?.updates) ? req.body.updates : [];
        const room = await Room_1.RoomModel.findOne({ roomId });
        if (!room) {
            res.status(404).json({ error: 'Workspace not found' });
            return;
        }
        const access = getUserRoomAccess(room, req.user);
        if (!access.allowed || access.role !== 'editor') {
            res.status(403).json({ error: 'You have view-only access in this workspace' });
            return;
        }
        const updateMap = new Map();
        for (const u of updates) {
            if (u && typeof u.id === 'string' && typeof u.content === 'string') {
                updateMap.set(u.id, u.content);
            }
        }
        room.files.forEach((f) => {
            if (updateMap.has(f.id)) {
                f.content = updateMap.get(f.id);
            }
        });
        room.lastEditedAt = new Date();
        await room.save();
        broadcastFilesSync(roomId, room.files);
        res.json({ files: room.files });
    }
    catch (error) {
        console.error('Bulk replace error:', error);
        res.status(500).json({ error: 'Failed to apply replace across files' });
    }
});
app.put('/api/room/:roomId/files/bridge-sync', requireAuth, async (req, res) => {
    try {
        const roomId = Array.isArray(req.params.roomId) ? req.params.roomId[0] : req.params.roomId;
        const replaceAll = Boolean(req.body?.replaceAll);
        const rawUpserts = Array.isArray(req.body?.upserts) ? req.body.upserts : [];
        const rawDeletes = Array.isArray(req.body?.deletes) ? req.body.deletes : [];
        const room = await Room_1.RoomModel.findOne({ roomId });
        if (!room) {
            res.status(404).json({ error: 'Workspace not found' });
            return;
        }
        const access = getUserRoomAccess(room, req.user);
        if (!access.allowed || access.role !== 'editor') {
            res.status(403).json({ error: 'You have view-only access in this workspace' });
            return;
        }
        const sanitizeRelativePath = (value) => {
            if (typeof value !== 'string')
                return null;
            const normalized = value.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
            if (!normalized)
                return null;
            const segments = normalized.split('/');
            if (segments.some((seg) => !seg || seg === '.' || seg === '..'))
                return null;
            return normalized;
        };
        const existingByKey = new Map();
        const currentFiles = room.files.map((f) => {
            const plain = {
                id: f.id,
                name: f.name,
                type: (f.type === 'folder' ? 'folder' : 'file'),
                language: f.language || 'text',
                content: typeof f.content === 'string' ? f.content : ''
            };
            existingByKey.set(`${plain.type}:${plain.name.toLowerCase()}`, plain);
            return plain;
        });
        let nextFiles;
        let createdCount = 0;
        let updatedCount = 0;
        let deletedCount = 0;
        if (replaceAll) {
            const seenKeys = new Set();
            nextFiles = [];
            for (const item of rawUpserts) {
                if (!item)
                    continue;
                const cleanPath = sanitizeRelativePath(item.name);
                if (!cleanPath)
                    continue;
                const itemType = item.type === 'folder' ? 'folder' : 'file';
                const key = `${itemType}:${cleanPath.toLowerCase()}`;
                if (seenKeys.has(key))
                    continue;
                seenKeys.add(key);
                const content = itemType === 'folder' || typeof item.content !== 'string' ? '' : item.content;
                const existing = existingByKey.get(key);
                if (existing) {
                    updatedCount += 1;
                }
                else {
                    createdCount += 1;
                }
                nextFiles.push({
                    id: existing ? existing.id : crypto_1.default.randomUUID(),
                    name: cleanPath,
                    type: itemType,
                    language: itemType === 'folder' ? 'text' : detectLanguage(cleanPath),
                    content
                });
            }
            deletedCount = currentFiles.filter((f) => !seenKeys.has(`${f.type}:${f.name.toLowerCase()}`)).length;
        }
        else {
            const deletePaths = new Set();
            for (const d of rawDeletes) {
                const cleanDel = sanitizeRelativePath(d);
                if (cleanDel)
                    deletePaths.add(cleanDel.toLowerCase());
            }
            nextFiles = currentFiles.filter((f) => {
                const lower = f.name.toLowerCase();
                for (const delPath of deletePaths) {
                    if (lower === delPath || lower.startsWith(`${delPath}/`)) {
                        deletedCount += 1;
                        return false;
                    }
                }
                return true;
            });
            const nextByKey = new Map();
            for (const f of nextFiles) {
                nextByKey.set(`${f.type}:${f.name.toLowerCase()}`, f);
            }
            for (const item of rawUpserts) {
                if (!item)
                    continue;
                const cleanPath = sanitizeRelativePath(item.name);
                if (!cleanPath)
                    continue;
                const itemType = item.type === 'folder' ? 'folder' : 'file';
                const content = itemType === 'folder' || typeof item.content !== 'string' ? '' : item.content;
                const key = `${itemType}:${cleanPath.toLowerCase()}`;
                const existing = nextByKey.get(key);
                if (existing) {
                    if (itemType === 'file' && existing.content !== content) {
                        existing.content = content;
                        updatedCount += 1;
                    }
                    existing.name = cleanPath;
                    existing.language = itemType === 'folder' ? 'text' : detectLanguage(cleanPath);
                }
                else {
                    const created = {
                        id: crypto_1.default.randomUUID(),
                        name: cleanPath,
                        type: itemType,
                        language: itemType === 'folder' ? 'text' : detectLanguage(cleanPath),
                        content
                    };
                    nextFiles.push(created);
                    nextByKey.set(key, created);
                    createdCount += 1;
                }
            }
        }
        const nextTotalBytes = getRoomTotalBytes(nextFiles);
        const ownerId = getRoomCreatorId(room.createdBy) || req.user.userId;
        const ownerQuota = await ensureUserReferralAndLimit(ownerId);
        const syncLimitErr = await checkWorkspaceImportLimits(ownerId, roomId, nextTotalBytes, ownerQuota.isPlus, ownerQuota.limits);
        if (syncLimitErr) {
            res.status(413).json({ error: syncLimitErr });
            return;
        }
        pendingSaves.forEach((entry, saveKey) => {
            if (entry.roomId === roomId) {
                clearTimeout(entry.timer);
                pendingSaves.delete(saveKey);
            }
        });
        room.lastEditedAt = new Date();
        room.set('files', nextFiles);
        await room.save();
        broadcastFilesSync(roomId, room.files);
        res.json({
            files: room.files,
            applied: { created: createdCount, updated: updatedCount, deleted: deletedCount },
            totalBytes: nextTotalBytes
        });
    }
    catch (error) {
        console.error('Local bridge sync error:', error);
        res.status(500).json({ error: 'Failed to sync local folder changes' });
    }
});
app.delete('/api/room/:roomId/files/:fileId', requireAuth, async (req, res) => {
    try {
        const roomId = Array.isArray(req.params.roomId) ? req.params.roomId[0] : req.params.roomId;
        const fileId = Array.isArray(req.params.fileId) ? req.params.fileId[0] : req.params.fileId;
        const room = await Room_1.RoomModel.findOne({ roomId });
        if (!room) {
            res.status(404).json({ error: 'Workspace not found' });
            return;
        }
        const access = getUserRoomAccess(room, req.user);
        if (!access.allowed || access.role !== 'editor') {
            res.status(403).json({ error: 'You have view-only access in this workspace' });
            return;
        }
        const target = room.files.find((f) => f.id === fileId);
        if (!target) {
            res.status(404).json({ error: 'Item not found' });
            return;
        }
        if (target.type === 'folder') {
            const folderPrefix = `${target.name}/`;
            room.files.pull(...room.files.filter((f) => f.id === fileId || f.name.startsWith(folderPrefix)).map((f) => f._id));
        }
        else {
            room.files.pull(target._id);
        }
        room.lastEditedAt = new Date();
        await room.save();
        broadcastFilesSync(roomId, room.files);
        res.json({ files: room.files });
    }
    catch (error) {
        console.error('Error deleting file/folder:', error);
        res.status(500).json({ error: 'Failed to delete item' });
    }
});
const INTERVIEW_TEMPLATES = {
    'js-dsa': {
        promptMarkdown: '## Two Sum\n\nGiven an array of integers `nums` and an integer `target`, return indices of the two numbers such that they add up to `target`.\n\n### Example\n```txt\nInput: nums = [2, 7, 11, 15], target = 9\nOutput: [0, 1]\n```\n\n### Constraints\n- Assume each input has exactly one solution.\n- Aim for `O(n)` time complexity.',
        files: [
            {
                name: 'solution.js',
                type: 'file',
                language: 'javascript',
                content: `function twoSum(nums, target) {\n  const seen = new Map();\n  for (let i = 0; i < nums.length; i++) {\n    const complement = target - nums[i];\n    if (seen.has(complement)) {\n      return [seen.get(complement), i];\n    }\n    seen.set(nums[i], i);\n  }\n  return [];\n}\n\nconsole.log('Test 1:', JSON.stringify(twoSum([2, 7, 11, 15], 9)));\nconsole.log('Test 2:', JSON.stringify(twoSum([3, 2, 4], 6)));\n`
            }
        ]
    },
    'ts-dsa': {
        promptMarkdown: '## Valid Parentheses\n\nGiven a string `s` containing `(`, `)`, `{`, `}`, `[` and `]`, determine if the input string is valid.\n\n- Open brackets must be closed by the same type and in the correct order.',
        files: [
            {
                name: 'solution.ts',
                type: 'file',
                language: 'typescript',
                content: `export function isValid(s: string): boolean {\n  const stack: string[] = [];\n  const pairs: Record<string, string> = { ')': '(', '}': '{', ']': '[' };\n  for (const ch of s) {\n    if (ch in pairs) {\n      if (stack.pop() !== pairs[ch]) return false;\n    } else {\n      stack.push(ch);\n    }\n  }\n  return stack.length === 0;\n}\n\nconsole.log('()[]{}:', isValid('()[]{}'));\nconsole.log('(]:', isValid('(]'));\n`
            }
        ]
    },
    'python-dsa': {
        promptMarkdown: '## Longest Substring Without Repeating Characters\n\nGiven a string `s`, find the length of the longest substring without repeating characters.\n\n### Example\n```txt\nInput: "abcabcbb"\nOutput: 3\n```',
        files: [
            {
                name: 'solution.py',
                type: 'file',
                language: 'python',
                content: `def length_of_longest_substring(s: str) -> int:\n    seen = {}\n    left = 0\n    best = 0\n    for right, ch in enumerate(s):\n        if ch in seen and seen[ch] >= left:\n            left = seen[ch] + 1\n        seen[ch] = right\n        best = max(best, right - left + 1)\n    return best\n\n\nif __name__ == "__main__":\n    print("abcabcbb ->", length_of_longest_substring("abcabcbb"))\n    print("bbbbb ->", length_of_longest_substring("bbbbb"))\n`
            }
        ]
    },
    'cpp-dsa': {
        promptMarkdown: '## Maximum Subarray (Kadane\'s Algorithm)\n\nGiven an integer array `nums`, find the contiguous subarray with the largest sum and return its sum.',
        files: [
            {
                name: 'main.cpp',
                type: 'file',
                language: 'cpp',
                content: `#include <iostream>\n#include <vector>\n#include <algorithm>\nusing namespace std;\n\nint maxSubArray(const vector<int>& nums) {\n    int best = nums[0], cur = nums[0];\n    for (size_t i = 1; i < nums.size(); ++i) {\n        cur = max(nums[i], cur + nums[i]);\n        best = max(best, cur);\n    }\n    return best;\n}\n\nint main() {\n    vector<int> nums = {-2, 1, -3, 4, -1, 2, 1, -5, 4};\n    cout << "Max Sum: " << maxSubArray(nums) << "\\n";\n    return 0;\n}\n`
            }
        ]
    },
    'java-dsa': {
        promptMarkdown: '## Binary Search\n\nGiven a sorted array of integers `nums` and a target `target`, return the index if found, otherwise `-1`.',
        files: [
            {
                name: 'Main.java',
                type: 'file',
                language: 'java',
                content: `public class Main {\n    public static int search(int[] nums, int target) {\n        int lo = 0, hi = nums.length - 1;\n        while (lo <= hi) {\n            int mid = lo + (hi - lo) / 2;\n            if (nums[mid] == target) return mid;\n            if (nums[mid] < target) lo = mid + 1;\n            else hi = mid - 1;\n        }\n        return -1;\n    }\n\n    public static void main(String[] args) {\n        int[] nums = {-1, 0, 3, 5, 9, 12};\n        System.out.println("Index of 9: " + search(nums, 9));\n    }\n}\n`
            }
        ]
    },
    'react-ui': {
        promptMarkdown: '## Interactive Search Filter\n\nBuild a live search filter / debounce widget using HTML, CSS, and JavaScript. Use **Run / Preview** to test live DOM rendering and console output.',
        files: [
            {
                name: 'index.html',
                type: 'file',
                language: 'html',
                content: `<div class="card">\n  <h2>Search Candidates</h2>\n  <input id="search" type="text" placeholder="Type a name..." />\n  <ul id="results"></ul>\n</div>\n`
            },
            {
                name: 'styles.css',
                type: 'file',
                language: 'css',
                content: `body {\n  font-family: system-ui, sans-serif;\n  background: #0f1117;\n  color: #e5e7eb;\n  padding: 20px;\n}\n.card {\n  max-width: 380px;\n  padding: 16px;\n  border: 1px solid #2b303b;\n  border-radius: 10px;\n  background: #161922;\n}\ninput {\n  width: 100%;\n  padding: 8px 10px;\n  border-radius: 6px;\n  border: 1px solid #303642;\n  background: #0f1117;\n  color: #fff;\n  box-sizing: border-box;\n}\nul {\n  margin: 12px 0 0;\n  padding-left: 18px;\n}\n`
            },
            {
                name: 'app.js',
                type: 'file',
                language: 'javascript',
                content: `const items = ['Aarav', 'Priya', 'Riya', 'Kabir', 'Ishant', 'Neha'];\nconst input = document.getElementById('search');\nconst list = document.getElementById('results');\n\nfunction render(query = '') {\n  const q = query.trim().toLowerCase();\n  const filtered = items.filter((n) => n.toLowerCase().includes(q));\n  list.innerHTML = filtered.map((n) => '<li>' + n + '</li>').join('') || '<li>No match</li>';\n}\n\ninput?.addEventListener('input', (e) => render(e.target.value));\nrender();\nconsole.log('UI initialized with', items.length, 'items');\n`
            }
        ]
    },
    blank: {
        promptMarkdown: '## Coding Challenge\n\nWrite your problem prompt here. You can update it live during the interview.',
        files: [
            {
                name: 'main.js',
                type: 'file',
                language: 'javascript',
                content: `// Start coding here\nconsole.log('Ready for interview!');\n`
            }
        ]
    }
};
const MAX_FREE_INTERVIEWS = 10;
const appendInterviewActivity = async (roomId, interviewerId, eventType, message, actorName) => {
    try {
        const entry = {
            id: crypto_1.default.randomUUID(),
            eventType,
            message,
            actorName,
            timestamp: new Date()
        };
        await InterviewEvaluation_1.InterviewEvaluationModel.findOneAndUpdate({ roomId }, {
            $setOnInsert: { interviewerId: getRoomCreatorId(interviewerId) || interviewerId },
            $push: { activityLog: { $each: [entry], $slice: -200 } }
        }, { upsert: true });
        return entry;
    }
    catch (err) {
        console.warn('Failed to log interview activity:', err);
        return null;
    }
};
const broadcastToRoom = (roomId, payload, options) => {
    const roomClients = rooms.get(roomId);
    if (!roomClients)
        return;
    const serialized = JSON.stringify(payload);
    roomClients.forEach((userData, client) => {
        if (options?.ownersOnly && !userData.isOwner)
            return;
        if (client.readyState === ws_1.WebSocket.OPEN) {
            client.send(serialized);
        }
    });
};
let wandboxCompilersCache = null;
const WANDBOX_FALLBACK_COMPILERS = {
    python: 'cpython-3.12.7',
    javascript: 'nodejs-20.17.0',
    typescript: 'typescript-5.6.2',
    cpp: 'gcc-head',
    c: 'gcc-head-c',
    java: 'openjdk-jdk-22+36',
    go: 'go-1.23.2',
    rust: 'rust-1.82.0'
};
const resolveWandboxCompiler = async (lang) => {
    const normalized = lang.toLowerCase();
    if (!wandboxCompilersCache || Date.now() - wandboxCompilersCache.fetchedAt > 6 * 60 * 60 * 1000) {
        try {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 5000);
            const listRes = await fetch('https://wandbox.org/api/list.json', { signal: controller.signal });
            clearTimeout(timeout);
            if (listRes.ok) {
                const raw = (await listRes.json());
                wandboxCompilersCache = {
                    fetchedAt: Date.now(),
                    list: raw
                        .filter((item) => typeof item.name === 'string' && typeof item.language === 'string')
                        .map((item) => ({ name: item.name, language: item.language }))
                };
            }
        }
        catch {
            // keep fallback
        }
    }
    const list = wandboxCompilersCache?.list || [];
    if (list.length > 0) {
        const findMatch = (pred) => list.find(pred)?.name;
        if (normalized === 'python' || normalized === 'py') {
            return findMatch((c) => c.name.startsWith('cpython-3.')) || findMatch((c) => c.language.toLowerCase() === 'python') || WANDBOX_FALLBACK_COMPILERS.python;
        }
        if (normalized === 'javascript' || normalized === 'js') {
            return findMatch((c) => c.name.startsWith('nodejs-2')) || findMatch((c) => c.name.startsWith('nodejs-')) || WANDBOX_FALLBACK_COMPILERS.javascript;
        }
        if (normalized === 'typescript' || normalized === 'ts') {
            return findMatch((c) => c.name.startsWith('typescript-')) || WANDBOX_FALLBACK_COMPILERS.typescript;
        }
        if (normalized === 'cpp' || normalized === 'c++') {
            return findMatch((c) => /^gcc-\d/.test(c.name) && !c.name.endsWith('-c')) || findMatch((c) => c.name === 'gcc-head') || WANDBOX_FALLBACK_COMPILERS.cpp;
        }
        if (normalized === 'c') {
            return findMatch((c) => /^gcc-\d.*-c$/.test(c.name)) || findMatch((c) => c.name === 'gcc-head-c') || WANDBOX_FALLBACK_COMPILERS.c;
        }
        if (normalized === 'java') {
            return findMatch((c) => c.name.startsWith('openjdk-')) || findMatch((c) => c.language.toLowerCase() === 'java') || WANDBOX_FALLBACK_COMPILERS.java;
        }
        if (normalized === 'go') {
            return findMatch((c) => c.name.startsWith('go-')) || WANDBOX_FALLBACK_COMPILERS.go;
        }
        if (normalized === 'rust' || normalized === 'rs') {
            return findMatch((c) => c.name.startsWith('rust-')) || WANDBOX_FALLBACK_COMPILERS.rust;
        }
    }
    return WANDBOX_FALLBACK_COMPILERS[normalized] || WANDBOX_FALLBACK_COMPILERS.python;
};
app.post('/api/interviews', requireAuth, requireNonGuest, async (req, res) => {
    try {
        const [existingInterviewCount, quotaInfo, settings] = await Promise.all([
            Room_1.RoomModel.countDocuments({ createdBy: req.user.userId, mode: 'interview' }),
            ensureUserReferralAndLimit(req.user.userId),
            getSystemSettings()
        ]);
        if (settings.maintenanceMode && !quotaInfo.isAdmin) {
            res.status(503).json({ error: 'CoSync is currently in maintenance mode.', maintenanceMode: true });
            return;
        }
        if (settings.pauseRoomCreation && !quotaInfo.isAdmin) {
            res.status(403).json({ error: 'Creating new rooms is temporarily paused.' });
            return;
        }
        if (!quotaInfo.isPlus && existingInterviewCount >= MAX_FREE_INTERVIEWS) {
            res.status(403).json({ error: `Free plan allows up to ${MAX_FREE_INTERVIEWS} interview rooms. Archive or delete an older interview first.` });
            return;
        }
        const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
        if (!rawName) {
            res.status(400).json({ error: 'Interview title is required.' });
            return;
        }
        if (!WORKSPACE_NAME_REGEX.test(rawName)) {
            res.status(400).json({ error: 'Interview title can only contain letters, numbers, spaces, hyphens, and underscores.' });
            return;
        }
        const templateKind = typeof req.body?.templateKind === 'string' && req.body.templateKind in INTERVIEW_TEMPLATES
            ? req.body.templateKind
            : 'js-dsa';
        const templateDef = INTERVIEW_TEMPLATES[templateKind];
        const durationMinutes = Math.max(0, Math.min(240, Number(req.body?.durationMinutes ?? 45) || 0));
        const requireLobby = req.body?.requireLobby !== false;
        const allowGuestJoin = req.body?.allowGuestJoin !== false;
        const candidateName = typeof req.body?.candidateName === 'string' ? req.body.candidateName.trim().slice(0, 60) : '';
        const promptMarkdown = typeof req.body?.promptMarkdown === 'string'
            ? req.body.promptMarkdown
            : templateDef.promptMarkdown;
        const invitedEmails = Array.isArray(req.body?.invitedEmails)
            ? req.body.invitedEmails
                .filter((e) => typeof e === 'string' && e.trim().includes('@'))
                .map((e) => e.trim().toLowerCase())
            : [];
        const shareVisibility = req.body?.shareVisibility === 'invited' || invitedEmails.length > 0 ? 'invited' : 'signed-in';
        const incomingFiles = Array.isArray(req.body?.files) && req.body.files.length > 0
            ? req.body.files
            : templateDef.files;
        const sanitizedFiles = [];
        let totalBytes = 0;
        for (const item of incomingFiles) {
            if (!item || typeof item.name !== 'string')
                continue;
            const cleanPath = item.name.trim().replace(/^\/+|\/+$/g, '');
            if (!cleanPath)
                continue;
            const itemType = item.type === 'folder' ? 'folder' : 'file';
            const content = itemType === 'folder' || typeof item.content !== 'string' ? '' : item.content;
            if (itemType === 'file') {
                totalBytes += Buffer.byteLength(content, 'utf8');
            }
            sanitizedFiles.push({
                id: crypto_1.default.randomUUID(),
                name: cleanPath,
                type: itemType,
                language: itemType === 'folder' ? 'text' : detectLanguage(cleanPath),
                content
            });
        }
        const createLimitErr = await checkWorkspaceImportLimits(req.user.userId, null, totalBytes, quotaInfo.isPlus, quotaInfo.limits);
        if (createLimitErr) {
            res.status(413).json({ error: createLimitErr });
            return;
        }
        const roomId = crypto_1.default.randomUUID();
        const initialStatus = requireLobby ? 'waiting' : 'live';
        const room = await Room_1.RoomModel.create({
            roomId,
            shareCode: createShareCode(),
            name: rawName,
            mode: 'interview',
            createdBy: req.user.userId,
            shareVisibility,
            shareRole: 'editor',
            invitedEmails,
            lastEditedAt: new Date(),
            interview: {
                status: initialStatus,
                durationMinutes,
                remainingSeconds: durationMinutes * 60,
                lastResumedAt: initialStatus === 'live' ? new Date() : null,
                endedAt: null,
                requireLobby,
                allowGuestJoin,
                admittedUserIds: [],
                promptMarkdown,
                candidateName,
                templateKind
            },
            files: sanitizedFiles
        });
        await InterviewEvaluation_1.InterviewEvaluationModel.create({
            roomId: room.roomId,
            interviewerId: req.user.userId,
            notes: '',
            ratings: { problemSolving: 0, codeQuality: 0, communication: 0 },
            recommendation: '',
            activityLog: [{
                    id: crypto_1.default.randomUUID(),
                    eventType: 'session_created',
                    message: `Interview room created (${durationMinutes > 0 ? `${durationMinutes} min` : 'untimed'})`,
                    actorName: req.user.name,
                    timestamp: new Date()
                }]
        });
        await recordAuditLog(req.user, 'interview_create', 'workspace', room.roomId, room.name, `Created interview session (${templateKind})`);
        res.status(201).json({
            room: formatRoomSummary(room)
        });
    }
    catch (error) {
        console.error('Error creating interview:', error);
        res.status(500).json({ error: 'Failed to create interview session' });
    }
});
app.post('/api/interviews/:roomId/state', requireAuth, requireNonGuest, async (req, res) => {
    try {
        const roomId = Array.isArray(req.params.roomId) ? req.params.roomId[0] : req.params.roomId;
        const action = typeof req.body?.action === 'string' ? req.body.action : '';
        const extraMinutes = Math.max(1, Math.min(60, Number(req.body?.minutes ?? 10) || 10));
        const room = await Room_1.RoomModel.findOne({ roomId, createdBy: req.user.userId, mode: 'interview' });
        if (!room || !room.interview) {
            res.status(404).json({ error: 'Interview session not found or unauthorized' });
            return;
        }
        const currentRemaining = computeInterviewRemainingSeconds(room.interview);
        let logMsg = '';
        let eventType = 'session_state';
        if (action === 'start' || action === 'resume') {
            room.interview.remainingSeconds = room.interview.status === 'waiting' && room.interview.durationMinutes > 0
                ? (room.interview.remainingSeconds || room.interview.durationMinutes * 60)
                : currentRemaining;
            room.interview.status = 'live';
            room.interview.lastResumedAt = new Date();
            room.interview.endedAt = null;
            eventType = action === 'start' ? 'session_started' : 'session_resumed';
            logMsg = action === 'start' ? 'Interview started' : 'Timer resumed';
        }
        else if (action === 'pause') {
            room.interview.remainingSeconds = currentRemaining;
            room.interview.status = 'paused';
            room.interview.lastResumedAt = null;
            eventType = 'session_paused';
            logMsg = 'Timer paused';
        }
        else if (action === 'extend') {
            room.interview.durationMinutes = Math.min(300, (room.interview.durationMinutes || 0) + extraMinutes);
            room.interview.remainingSeconds = currentRemaining + extraMinutes * 60;
            if (room.interview.status === 'live') {
                room.interview.lastResumedAt = new Date();
            }
            eventType = 'session_extended';
            logMsg = `Extended timer by +${extraMinutes} min`;
        }
        else if (action === 'end') {
            room.interview.remainingSeconds = currentRemaining;
            room.interview.status = 'ended';
            room.interview.lastResumedAt = null;
            room.interview.endedAt = new Date();
            eventType = 'session_ended';
            logMsg = 'Interview ended (editor locked to read-only for candidates)';
        }
        else if (action === 'reopen') {
            room.interview.status = 'paused';
            room.interview.endedAt = null;
            eventType = 'session_reopened';
            logMsg = 'Interview reopened by interviewer';
        }
        else {
            res.status(400).json({ error: 'Invalid interview state action' });
            return;
        }
        await room.save();
        const activityEntry = await appendInterviewActivity(roomId, room.createdBy, eventType, logMsg, req.user.name);
        const formatted = formatInterviewSummary(room.interview);
        broadcastToRoom(roomId, {
            type: 'interview_state',
            interview: formatted
        });
        if (activityEntry) {
            broadcastToRoom(roomId, { type: 'interview_activity_logged', entry: activityEntry }, { ownersOnly: true });
        }
        const roomClients = rooms.get(roomId);
        if (roomClients) {
            roomClients.forEach((uData) => {
                if (!uData.isOwner) {
                    uData.role = room.interview?.status === 'ended' || room.shareRole === 'viewer' ? 'viewer' : 'editor';
                }
            });
            broadcastRoomUsers(roomId);
        }
        res.json({ interview: formatted });
    }
    catch (error) {
        console.error('Interview state update error:', error);
        res.status(500).json({ error: 'Failed to update interview state' });
    }
});
app.post('/api/interviews/:roomId/admit', requireAuth, requireNonGuest, async (req, res) => {
    try {
        const roomId = Array.isArray(req.params.roomId) ? req.params.roomId[0] : req.params.roomId;
        const targetUserId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
        const admitAll = Boolean(req.body?.admitAll);
        const room = await Room_1.RoomModel.findOne({ roomId, createdBy: req.user.userId, mode: 'interview' });
        if (!room || !room.interview) {
            res.status(404).json({ error: 'Interview session not found or unauthorized' });
            return;
        }
        const roomLobby = lobbyClients.get(roomId);
        const admittedNames = [];
        const admittedSet = new Set(Array.isArray(room.interview.admittedUserIds) ? room.interview.admittedUserIds : []);
        if (roomLobby) {
            roomLobby.forEach((candidate, client) => {
                if (admitAll || (targetUserId && candidate.userId === targetUserId)) {
                    admittedSet.add(candidate.userId);
                    admittedNames.push(candidate.name);
                    if (client.readyState === ws_1.WebSocket.OPEN) {
                        client.send(JSON.stringify({ type: 'interview_admitted' }));
                    }
                    roomLobby.delete(client);
                }
            });
        }
        if (targetUserId) {
            admittedSet.add(targetUserId);
        }
        room.interview.admittedUserIds = Array.from(admittedSet);
        if (room.interview.status === 'waiting') {
            room.interview.status = 'live';
            room.interview.remainingSeconds = room.interview.durationMinutes > 0 ? room.interview.durationMinutes * 60 : 0;
            room.interview.lastResumedAt = new Date();
        }
        await room.save();
        const msg = admittedNames.length > 0
            ? `Admitted ${admittedNames.join(', ')} into interview`
            : 'Started interview and opened lobby';
        const activityEntry = await appendInterviewActivity(roomId, room.createdBy, 'candidate_admitted', msg, req.user.name);
        const formatted = formatInterviewSummary(room.interview);
        broadcastToRoom(roomId, { type: 'interview_state', interview: formatted });
        broadcastLobbyUpdate(roomId);
        if (activityEntry) {
            broadcastToRoom(roomId, { type: 'interview_activity_logged', entry: activityEntry }, { ownersOnly: true });
        }
        res.json({ interview: formatted, admittedNames });
    }
    catch (error) {
        console.error('Interview admit error:', error);
        res.status(500).json({ error: 'Failed to admit candidate' });
    }
});
app.post('/api/interviews/:roomId/prompt', requireAuth, requireNonGuest, async (req, res) => {
    try {
        const roomId = Array.isArray(req.params.roomId) ? req.params.roomId[0] : req.params.roomId;
        const promptMarkdown = typeof req.body?.promptMarkdown === 'string' ? req.body.promptMarkdown : '';
        const room = await Room_1.RoomModel.findOne({ roomId, createdBy: req.user.userId, mode: 'interview' });
        if (!room || !room.interview) {
            res.status(404).json({ error: 'Interview session not found or unauthorized' });
            return;
        }
        room.interview.promptMarkdown = promptMarkdown;
        await room.save();
        const activityEntry = await appendInterviewActivity(roomId, room.createdBy, 'prompt_updated', 'Updated interview problem prompt', req.user.name);
        broadcastToRoom(roomId, { type: 'interview_prompt_updated', promptMarkdown });
        if (activityEntry) {
            broadcastToRoom(roomId, { type: 'interview_activity_logged', entry: activityEntry }, { ownersOnly: true });
        }
        res.json({ promptMarkdown });
    }
    catch (error) {
        console.error('Interview prompt update error:', error);
        res.status(500).json({ error: 'Failed to update prompt' });
    }
});
app.get('/api/interviews/:roomId/evaluation', requireAuth, requireNonGuest, async (req, res) => {
    try {
        const roomId = Array.isArray(req.params.roomId) ? req.params.roomId[0] : req.params.roomId;
        const room = await Room_1.RoomModel.findOne({ roomId, createdBy: req.user.userId, mode: 'interview' });
        if (!room) {
            res.status(404).json({ error: 'Only the interviewer can view private evaluation notes and review details.' });
            return;
        }
        let evaluation = await InterviewEvaluation_1.InterviewEvaluationModel.findOne({ roomId });
        if (!evaluation) {
            evaluation = await InterviewEvaluation_1.InterviewEvaluationModel.create({
                roomId,
                interviewerId: req.user.userId
            });
        }
        res.json({
            evaluation: {
                notes: evaluation.notes || '',
                ratings: evaluation.ratings || { problemSolving: 0, codeQuality: 0, communication: 0 },
                recommendation: evaluation.recommendation || '',
                activityLog: evaluation.activityLog || []
            },
            room: {
                roomId: room.roomId,
                shareCode: room.shareCode,
                name: room.name,
                files: room.files,
                interview: formatInterviewSummary(room.interview),
                updatedAt: room.lastEditedAt || room.updatedAt,
                createdAt: room.get('createdAt')
            }
        });
    }
    catch (error) {
        console.error('Fetch interview evaluation error:', error);
        res.status(500).json({ error: 'Failed to load interview evaluation' });
    }
});
app.put('/api/interviews/:roomId/evaluation', requireAuth, requireNonGuest, async (req, res) => {
    try {
        const roomId = Array.isArray(req.params.roomId) ? req.params.roomId[0] : req.params.roomId;
        const room = await Room_1.RoomModel.findOne({ roomId, createdBy: req.user.userId, mode: 'interview' });
        if (!room) {
            res.status(404).json({ error: 'Only the interviewer can update private evaluation notes.' });
            return;
        }
        const notes = typeof req.body?.notes === 'string' ? req.body.notes : '';
        const clampRating = (n) => Math.max(0, Math.min(5, Math.round(Number(n) || 0)));
        const ratings = {
            problemSolving: clampRating(req.body?.ratings?.problemSolving),
            codeQuality: clampRating(req.body?.ratings?.codeQuality),
            communication: clampRating(req.body?.ratings?.communication)
        };
        const validRecs = new Set(['strong_yes', 'yes', 'neutral', 'no', 'strong_no', '']);
        const recommendation = validRecs.has(req.body?.recommendation) ? req.body.recommendation : '';
        const evaluation = await InterviewEvaluation_1.InterviewEvaluationModel.findOneAndUpdate({ roomId }, {
            $setOnInsert: { interviewerId: req.user.userId },
            $set: { notes, ratings, recommendation }
        }, { new: true, upsert: true });
        res.json({
            evaluation: {
                notes: evaluation.notes || '',
                ratings: evaluation.ratings || { problemSolving: 0, codeQuality: 0, communication: 0 },
                recommendation: evaluation.recommendation || '',
                activityLog: evaluation.activityLog || []
            }
        });
    }
    catch (error) {
        console.error('Save interview evaluation error:', error);
        res.status(500).json({ error: 'Failed to save interview evaluation' });
    }
});
app.post('/api/interviews/:roomId/duplicate', requireAuth, requireNonGuest, async (req, res) => {
    try {
        const [existingInterviewCount, quotaInfo, settings] = await Promise.all([
            Room_1.RoomModel.countDocuments({ createdBy: req.user.userId, mode: 'interview' }),
            ensureUserReferralAndLimit(req.user.userId),
            getSystemSettings()
        ]);
        if (settings.maintenanceMode && !quotaInfo.isAdmin) {
            res.status(503).json({ error: 'CoSync is currently in maintenance mode.', maintenanceMode: true });
            return;
        }
        if (!quotaInfo.isPlus && existingInterviewCount >= MAX_FREE_INTERVIEWS) {
            res.status(403).json({ error: `Free plan allows up to ${MAX_FREE_INTERVIEWS} interview rooms.` });
            return;
        }
        const roomId = Array.isArray(req.params.roomId) ? req.params.roomId[0] : req.params.roomId;
        const source = await Room_1.RoomModel.findOne({ roomId, createdBy: req.user.userId, mode: 'interview' });
        if (!source) {
            res.status(404).json({ error: 'Interview session not found' });
            return;
        }
        const customName = typeof req.body?.name === 'string' && WORKSPACE_NAME_REGEX.test(req.body.name.trim())
            ? req.body.name.trim()
            : `${source.name} copy`.slice(0, 40);
        const clonedFiles = source.files.map((f) => ({
            id: crypto_1.default.randomUUID(),
            name: f.name,
            type: f.type,
            language: f.language,
            content: f.content
        }));
        const durationMinutes = Number(source.interview?.durationMinutes ?? 45);
        const requireLobby = source.interview?.requireLobby !== false;
        const newRoom = await Room_1.RoomModel.create({
            roomId: crypto_1.default.randomUUID(),
            shareCode: createShareCode(),
            name: customName,
            mode: 'interview',
            createdBy: req.user.userId,
            shareVisibility: source.shareVisibility || 'signed-in',
            shareRole: 'editor',
            invitedEmails: [],
            lastEditedAt: new Date(),
            interview: {
                status: requireLobby ? 'waiting' : 'live',
                durationMinutes,
                remainingSeconds: durationMinutes * 60,
                lastResumedAt: requireLobby ? null : new Date(),
                endedAt: null,
                requireLobby,
                allowGuestJoin: source.interview?.allowGuestJoin !== false,
                admittedUserIds: [],
                promptMarkdown: source.interview?.promptMarkdown || '',
                candidateName: '',
                templateKind: source.interview?.templateKind || 'js-dsa'
            },
            files: clonedFiles
        });
        await InterviewEvaluation_1.InterviewEvaluationModel.create({
            roomId: newRoom.roomId,
            interviewerId: req.user.userId,
            notes: '',
            ratings: { problemSolving: 0, codeQuality: 0, communication: 0 },
            recommendation: '',
            activityLog: [{
                    id: crypto_1.default.randomUUID(),
                    eventType: 'session_created',
                    message: `Cloned from interview "${source.name}"`,
                    actorName: req.user.name,
                    timestamp: new Date()
                }]
        });
        res.status(201).json({ room: formatRoomSummary(newRoom) });
    }
    catch (error) {
        console.error('Error duplicating interview:', error);
        res.status(500).json({ error: 'Failed to clone interview' });
    }
});
app.post('/api/execute', requireAuth, async (req, res) => {
    try {
        const language = typeof req.body?.language === 'string' ? req.body.language.trim().toLowerCase() : '';
        const code = typeof req.body?.code === 'string' ? req.body.code : '';
        const stdin = typeof req.body?.stdin === 'string' ? req.body.stdin : '';
        const roomId = typeof req.body?.roomId === 'string' ? req.body.roomId.trim() : '';
        if (!language || !code.trim()) {
            res.status(400).json({ error: 'Language and non-empty code are required.' });
            return;
        }
        if (Buffer.byteLength(code, 'utf8') > 200 * 1024) {
            res.status(413).json({ error: 'Code snippet too large to execute (max 200 KB).' });
            return;
        }
        if (roomId) {
            const room = await Room_1.RoomModel.findOne({ roomId }).select('roomId mode createdBy shareVisibility shareRole invitedEmails interview');
            if (room) {
                const access = getUserRoomAccess(room, req.user);
                if (!access.allowed) {
                    res.status(403).json({ error: 'Access denied to run code for this room.' });
                    return;
                }
                if (room.mode === 'interview') {
                    const entry = await appendInterviewActivity(roomId, room.createdBy, 'code_run', `Executed ${language} code`, req.user.name);
                    if (entry) {
                        broadcastToRoom(roomId, { type: 'interview_activity_logged', entry }, { ownersOnly: true });
                    }
                }
            }
        }
        const startedAt = Date.now();
        const compiler = await resolveWandboxCompiler(language);
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 15000);
        const wbRes = await fetch('https://wandbox.org/api/compile.json', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                compiler,
                code,
                stdin
            }),
            signal: controller.signal
        });
        clearTimeout(timeout);
        if (!wbRes.ok) {
            const text = await wbRes.text().catch(() => '');
            res.status(502).json({ error: `Code runner returned HTTP ${wbRes.status}${text ? `: ${text.slice(0, 120)}` : ''}` });
            return;
        }
        const wbData = (await wbRes.json());
        const stdout = [wbData.compiler_output, wbData.program_output].filter(Boolean).join('');
        const stderr = [wbData.compiler_error, wbData.program_error, wbData.signal ? `Signal: ${wbData.signal}` : ''].filter(Boolean).join('\n');
        const exitCode = Number(wbData.status ?? (stderr ? 1 : 0));
        res.json({
            stdout,
            stderr,
            exitCode: Number.isNaN(exitCode) ? 0 : exitCode,
            compiler,
            durationMs: Date.now() - startedAt,
            provider: 'wandbox'
        });
    }
    catch (error) {
        const isAbort = error instanceof Error && error.name === 'AbortError';
        console.error('Code execution error:', error);
        res.status(isAbort ? 504 : 500).json({
            error: isAbort ? 'Code execution timed out (15s limit).' : 'Failed to execute code.'
        });
    }
});
const server = http_1.default.createServer(app);
const wss = new ws_1.WebSocketServer({ server });
const rooms = new Map();
const lobbyClients = new Map();
const socketUserIds = new Map();
const pendingSaves = new Map();
const getLobbyListForRoom = (roomId) => {
    const roomLobby = lobbyClients.get(roomId);
    if (!roomLobby)
        return [];
    const deduped = new Map();
    roomLobby.forEach((entry) => {
        deduped.set(entry.userId, entry);
    });
    return Array.from(deduped.values());
};
const broadcastLobbyUpdate = (roomId) => {
    const waitingCandidates = getLobbyListForRoom(roomId);
    broadcastToRoom(roomId, {
        type: 'interview_lobby_update',
        waitingCandidates
    }, { ownersOnly: true });
};
const disconnectUserSockets = (targetUserId, reason = 'Your account has been suspended by an administrator.') => {
    rooms.forEach((roomClients, roomId) => {
        let removed = false;
        roomClients.forEach((userData, client) => {
            if (socketUserIds.get(client) === targetUserId) {
                removed = true;
                if (client.readyState === ws_1.WebSocket.OPEN) {
                    client.send(JSON.stringify({ type: 'room_error', error: reason }));
                }
                client.close();
            }
        });
        if (removed) {
            broadcastRoomUsers(roomId);
        }
    });
};
const closeRoomSockets = (roomId, reason = 'Workspace removed by an administrator.') => {
    const roomClients = rooms.get(roomId);
    if (!roomClients)
        return;
    roomClients.forEach((_, client) => {
        if (client.readyState === ws_1.WebSocket.OPEN) {
            client.send(JSON.stringify({ type: 'room_error', error: reason }));
        }
        client.close();
    });
    for (const saveKey of Array.from(pendingSaves.keys())) {
        if (saveKey.startsWith(`${roomId}:`)) {
            const entry = pendingSaves.get(saveKey);
            if (entry)
                clearTimeout(entry.timer);
            pendingSaves.delete(saveKey);
        }
    }
    rooms.delete(roomId);
};
const flushFileSave = async (saveKey) => {
    const entry = pendingSaves.get(saveKey);
    if (!entry)
        return;
    clearTimeout(entry.timer);
    pendingSaves.delete(saveKey);
    try {
        await Room_1.RoomModel.updateOne({ roomId: entry.roomId, "files.id": entry.fileId }, { $set: { "files.$.content": entry.content, lastEditedAt: new Date() } });
        const roomClients = rooms.get(entry.roomId);
        if (roomClients) {
            roomClients.forEach((userData, client) => {
                if (client.readyState === ws_1.WebSocket.OPEN) {
                    client.send(JSON.stringify({
                        type: 'file_saved',
                        fileId: entry.fileId
                    }));
                }
            });
        }
    }
    catch (error) {
        console.error("Failed to save to database:", error);
    }
};
const getRandomColor = () => {
    const colors = ['#6366F1', '#818CF8', '#38BDF8', '#34D399', '#A78BFA', '#2DD4BF'];
    return colors[Math.floor(Math.random() * colors.length)];
};
const broadcastRoomUsers = (roomId) => {
    const roomClients = rooms.get(roomId);
    if (!roomClients)
        return;
    const dedupedByUser = new Map();
    roomClients.forEach((userData, client) => {
        const uid = socketUserIds.get(client) || userData.id;
        const prev = dedupedByUser.get(uid);
        if (!prev || userData.activeFileId || !prev.activeFileId) {
            dedupedByUser.set(uid, userData);
        }
    });
    const users = Array.from(dedupedByUser.values());
    roomClients.forEach((userData, client) => {
        if (client.readyState === ws_1.WebSocket.OPEN) {
            client.send(JSON.stringify({
                type: 'room_users',
                users
            }));
        }
    });
};
const broadcastFilesSync = (roomId, files) => {
    const roomClients = rooms.get(roomId);
    if (!roomClients)
        return;
    roomClients.forEach((userData, client) => {
        if (client.readyState === ws_1.WebSocket.OPEN) {
            client.send(JSON.stringify({
                type: 'files_sync',
                files
            }));
        }
    });
};
app.get('/api/admin/overview', requireAuth, requireAdmin, async (req, res) => {
    try {
        const now = new Date();
        const startOfToday = new Date(now);
        startOfToday.setHours(0, 0, 0, 0);
        const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        const fourteenDaysAgo = new Date(startOfToday.getTime() - 13 * 24 * 60 * 60 * 1000);
        const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
        const [allUsers, allRooms, settings, recentAuditCount] = await Promise.all([
            User_1.UserModel.find().select('email role isSuspended githubAccessToken createdAt lastActiveAt'),
            Room_1.RoomModel.find().select('roomId name files createdAt updatedAt'),
            getSystemSettings(),
            AuditLog_1.AuditLogModel.countDocuments({ createdAt: { $gte: sevenDaysAgo } })
        ]);
        const limits = getEffectiveLimits(settings);
        let adminsCount = 0;
        let newUsersToday = 0;
        let newUsers7d = 0;
        let newUsers30d = 0;
        let githubConnectedUsers = 0;
        let suspendedUsers = 0;
        let activeUsers24h = 0;
        const dayBuckets = new Map();
        for (let i = 0; i < 14; i++) {
            const d = new Date(fourteenDaysAgo.getTime() + i * 24 * 60 * 60 * 1000);
            const key = d.toISOString().slice(0, 10);
            const label = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
            dayBuckets.set(key, { label, users: 0, workspaces: 0 });
        }
        for (const u of allUsers) {
            if (isAdminRecord(u))
                adminsCount += 1;
            if (u.githubAccessToken)
                githubConnectedUsers += 1;
            if (u.isSuspended)
                suspendedUsers += 1;
            const createdAt = u.get('createdAt') ? new Date(u.get('createdAt')) : null;
            if (createdAt) {
                if (createdAt >= startOfToday)
                    newUsersToday += 1;
                if (createdAt >= sevenDaysAgo)
                    newUsers7d += 1;
                if (createdAt >= thirtyDaysAgo)
                    newUsers30d += 1;
                const bKey = createdAt.toISOString().slice(0, 10);
                const bucket = dayBuckets.get(bKey);
                if (bucket)
                    bucket.users += 1;
            }
            const lastActive = u.lastActiveAt ? new Date(u.lastActiveAt) : createdAt;
            if (lastActive && lastActive >= oneDayAgo)
                activeUsers24h += 1;
        }
        let totalStorageBytes = 0;
        let newWorkspaces7d = 0;
        const roomNameMap = new Map();
        for (const r of allRooms) {
            roomNameMap.set(r.roomId, r.name || 'Untitled Workspace');
            totalStorageBytes += getRoomTotalBytes(r.files);
            const createdAt = r.get('createdAt') ? new Date(r.get('createdAt')) : null;
            if (createdAt) {
                if (createdAt >= sevenDaysAgo)
                    newWorkspaces7d += 1;
                const bKey = createdAt.toISOString().slice(0, 10);
                const bucket = dayBuckets.get(bKey);
                if (bucket)
                    bucket.workspaces += 1;
            }
        }
        let liveOnlineUsers = 0;
        const liveRooms = [];
        rooms.forEach((clients, activeRoomId) => {
            if (clients.size > 0) {
                liveOnlineUsers += clients.size;
                liveRooms.push({
                    roomId: activeRoomId,
                    name: roomNameMap.get(activeRoomId) || 'Workspace',
                    activeUsersCount: clients.size,
                    userNames: Array.from(clients.values()).map((u) => u.name)
                });
            }
        });
        const expiresAt = settings.announcementExpiresAt ? new Date(settings.announcementExpiresAt) : null;
        res.json({
            stats: {
                totalUsers: allUsers.length,
                adminsCount,
                totalWorkspaces: allRooms.length,
                totalStorageBytes,
                newUsersToday,
                newUsers7d,
                newUsers30d,
                newWorkspaces7d,
                activeUsers24h,
                githubConnectedUsers,
                suspendedUsers,
                liveRoomsCount: liveRooms.length,
                liveOnlineUsers,
                recentAuditCount
            },
            activitySeries14d: Array.from(dayBuckets.entries()).map(([date, vals]) => ({
                date,
                label: vals.label,
                users: vals.users,
                workspaces: vals.workspaces
            })),
            systemHealth: {
                databaseConnected: mongoose_1.default.connection.readyState === 1,
                websocketReady: true,
                uptimeSeconds: Math.floor(process.uptime()),
                generatedAt: now.toISOString()
            },
            liveRooms,
            systemSettings: {
                announcementText: settings.announcementText || '',
                announcementType: normalizeAnnouncementStyle(settings.announcementType),
                announcementAudience: settings.announcementAudience || 'all',
                announcementExpiresAt: expiresAt ? expiresAt.toISOString() : null,
                announcementHistory: (settings.announcementHistory || []).slice(-8).reverse(),
                pauseNewSignups: Boolean(settings.pauseNewSignups),
                pauseRoomCreation: Boolean(settings.pauseRoomCreation),
                maintenanceMode: Boolean(settings.maintenanceMode),
                baseWorkspaceLimit: limits.baseWorkspaceLimit,
                maxInviteBonus: limits.maxInviteBonus,
                freeTotalStorageMb: limits.freeTotalStorageMb,
                plusTotalStorageMb: limits.plusTotalStorageMb
            }
        });
    }
    catch (error) {
        console.error('Admin overview error:', error);
        res.status(500).json({ error: 'Failed to load admin overview' });
    }
});
app.get('/api/admin/users', requireAuth, requireAdmin, async (req, res) => {
    try {
        const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
        const [users, allRooms, settings] = await Promise.all([
            User_1.UserModel.find().sort({ createdAt: -1 }).select('name email picture role plan isSuspended suspensionReason extraWorkspaceSlots githubUsername referralCode referralBonusWorkspaces createdAt lastActiveAt'),
            Room_1.RoomModel.find().select('createdBy files'),
            getSystemSettings()
        ]);
        const limits = getEffectiveLimits(settings);
        const roomStatsByUser = new Map();
        for (const room of allRooms) {
            const ownerId = getRoomCreatorId(room.createdBy);
            if (!ownerId)
                continue;
            const prev = roomStatsByUser.get(ownerId) || { count: 0, bytes: 0 };
            prev.count += 1;
            prev.bytes += getRoomTotalBytes(room.files);
            roomStatsByUser.set(ownerId, prev);
        }
        const mapped = users
            .filter((u) => {
            if (!q)
                return true;
            return (u.name.toLowerCase().includes(q) ||
                u.email.toLowerCase().includes(q) ||
                (u.githubUsername || '').toLowerCase().includes(q));
        })
            .map((u) => {
            const uid = u._id.toString();
            const stats = roomStatsByUser.get(uid) || { count: 0, bytes: 0 };
            const adminFlag = isAdminRecord(u);
            const plusFlag = isPlusRecord(u);
            const bonus = Math.min(limits.maxInviteBonus, u.referralBonusWorkspaces || 0);
            const extraSlots = Math.max(0, u.extraWorkspaceSlots || 0);
            return {
                id: uid,
                name: u.name,
                maskedEmail: maskEmailAddress(u.email),
                picture: u.picture || '',
                role: adminFlag ? 'admin' : 'user',
                plan: plusFlag ? 'plus' : 'free',
                isSuperAdmin: u.email.trim().toLowerCase() === SUPER_ADMIN_EMAIL,
                isSuspended: Boolean(u.isSuspended),
                suspensionReason: u.suspensionReason || '',
                githubUsername: u.githubUsername || '',
                referralCode: u.referralCode || '',
                referralBonusWorkspaces: bonus,
                extraWorkspaceSlots: extraSlots,
                maxWorkspaces: plusFlag ? PLUS_MAX_WORKSPACES : limits.baseWorkspaceLimit + bonus + extraSlots,
                workspaceCount: stats.count,
                storageBytes: stats.bytes,
                createdAt: u.get('createdAt'),
                lastActiveAt: u.lastActiveAt || u.get('createdAt')
            };
        });
        res.json({ users: mapped });
    }
    catch (error) {
        console.error('Admin users error:', error);
        res.status(500).json({ error: 'Failed to load users' });
    }
});
app.patch('/api/admin/users/:userId', requireAuth, requireAdmin, async (req, res) => {
    try {
        const userId = Array.isArray(req.params.userId) ? req.params.userId[0] : req.params.userId;
        if (!mongoose_1.default.Types.ObjectId.isValid(userId)) {
            res.status(400).json({ error: 'Invalid user ID' });
            return;
        }
        const target = await User_1.UserModel.findById(userId);
        if (!target) {
            res.status(404).json({ error: 'User not found' });
            return;
        }
        const targetIsSuperAdmin = (target.email || '').trim().toLowerCase() === SUPER_ADMIN_EMAIL;
        const isSelf = target._id.toString() === req.user.userId;
        const auditActions = [];
        if (typeof req.body?.extraWorkspaceSlots === 'number' && Number.isFinite(req.body.extraWorkspaceSlots)) {
            const nextSlots = Math.max(0, Math.min(500, Math.floor(req.body.extraWorkspaceSlots)));
            if (nextSlots !== (target.extraWorkspaceSlots || 0)) {
                auditActions.push({
                    action: 'update_slots',
                    details: `Extra workspace slots changed from ${target.extraWorkspaceSlots || 0} to ${nextSlots}`
                });
                target.extraWorkspaceSlots = nextSlots;
            }
        }
        if (typeof req.body?.isSuspended === 'boolean') {
            if (targetIsSuperAdmin || isSelf) {
                res.status(400).json({ error: 'Cannot suspend the owner or your own account' });
                return;
            }
            const cleanReason = typeof req.body?.suspensionReason === 'string' ? req.body.suspensionReason.trim().slice(0, 200) : '';
            target.isSuspended = req.body.isSuspended;
            target.suspensionReason = req.body.isSuspended ? cleanReason : '';
            if (target.isSuspended) {
                const msg = cleanReason
                    ? `Your account has been suspended by an administrator. Reason: ${cleanReason}`
                    : 'Your account has been suspended by an administrator.';
                disconnectUserSockets(target._id.toString(), msg);
                auditActions.push({
                    action: 'suspend_user',
                    details: cleanReason ? `Suspended user: ${cleanReason}` : 'Suspended user account'
                });
            }
            else {
                auditActions.push({
                    action: 'restore_user',
                    details: 'Restored suspended user account'
                });
            }
        }
        if (req.body?.role === 'user' || req.body?.role === 'admin') {
            if (targetIsSuperAdmin && req.body.role !== 'admin') {
                res.status(400).json({ error: 'Cannot demote the platform owner' });
                return;
            }
            if (isSelf && req.body.role !== 'admin') {
                res.status(400).json({ error: 'Cannot remove your own admin role' });
                return;
            }
            if (target.role !== req.body.role) {
                auditActions.push({
                    action: 'change_role',
                    details: `Changed role to ${req.body.role}`
                });
                target.role = req.body.role;
                if (req.body.role === 'admin') {
                    target.plan = 'plus';
                }
            }
        }
        if (req.body?.plan === 'free' || req.body?.plan === 'plus') {
            if (targetIsSuperAdmin && req.body.plan !== 'plus') {
                res.status(400).json({ error: 'Cannot downgrade the platform owner' });
                return;
            }
            if (target.plan !== req.body.plan) {
                auditActions.push({
                    action: 'change_plan',
                    details: `Changed plan to ${req.body.plan === 'plus' ? 'Plus' : 'Free'}`
                });
                target.plan = req.body.plan;
            }
        }
        await target.save();
        for (const item of auditActions) {
            await recordAuditLog(req.user, item.action, 'user', target._id.toString(), `${target.name} (${maskEmailAddress(target.email)})`, item.details);
        }
        res.json({
            success: true,
            user: {
                id: target._id.toString(),
                role: isAdminRecord(target) ? 'admin' : 'user',
                plan: isPlusRecord(target) ? 'plus' : 'free',
                isSuspended: Boolean(target.isSuspended),
                suspensionReason: target.suspensionReason || '',
                extraWorkspaceSlots: Math.max(0, target.extraWorkspaceSlots || 0)
            }
        });
    }
    catch (error) {
        console.error('Admin update user error:', error);
        res.status(500).json({ error: 'Failed to update user' });
    }
});
app.get('/api/admin/workspaces', requireAuth, requireAdmin, async (req, res) => {
    try {
        const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
        const allRooms = await Room_1.RoomModel.find()
            .sort({ lastEditedAt: -1, updatedAt: -1 })
            .populate('createdBy', 'name email picture');
        const mapped = allRooms
            .map((room) => {
            const ownerDoc = room.createdBy;
            const liveClients = rooms.get(room.roomId);
            const name = room.name || 'Untitled Workspace';
            const fileCount = room.files.filter((f) => f.type !== 'folder').length;
            const totalBytes = getRoomTotalBytes(room.files);
            const isTestLike = Boolean(room.isSample) ||
                /^untitled/i.test(name.trim()) ||
                /^test/i.test(name.trim()) ||
                fileCount === 0;
            return {
                roomId: room.roomId,
                shortId: room.roomId.slice(0, 8),
                name,
                ownerId: ownerDoc?._id?.toString() || '',
                ownerName: ownerDoc?.name || 'Unknown',
                maskedOwnerEmail: ownerDoc?.email ? maskEmailAddress(ownerDoc.email) : '—',
                ownerPicture: ownerDoc?.picture || '',
                fileCount,
                totalBytes,
                isTestLike,
                isArchived: Boolean(room.isArchived),
                githubRepo: room.githubRepo || '',
                githubBranch: room.githubBranch || '',
                shareVisibility: room.shareVisibility || 'invited',
                shareRole: room.shareRole || 'viewer',
                liveUsersCount: liveClients ? liveClients.size : 0,
                updatedAt: room.lastEditedAt || room.updatedAt,
                createdAt: room.get('createdAt')
            };
        })
            .filter((ws) => {
            if (!q)
                return true;
            return (ws.name.toLowerCase().includes(q) ||
                ws.roomId.toLowerCase().includes(q) ||
                ws.ownerName.toLowerCase().includes(q) ||
                ws.maskedOwnerEmail.toLowerCase().includes(q) ||
                ws.githubRepo.toLowerCase().includes(q));
        });
        res.json({ workspaces: mapped });
    }
    catch (error) {
        console.error('Admin workspaces error:', error);
        res.status(500).json({ error: 'Failed to load workspaces' });
    }
});
app.post('/api/admin/workspaces/bulk-lock', requireAuth, requireAdmin, async (req, res) => {
    try {
        const result = await Room_1.RoomModel.updateMany({ shareVisibility: 'signed-in' }, { $set: { shareVisibility: 'invited', shareRole: 'viewer' } });
        const lockedCount = result.modifiedCount || 0;
        await recordAuditLog(req.user, 'bulk_lock_workspaces', 'system', 'workspaces', 'Legacy public links', `Restricted ${lockedCount} legacy signed-in workspaces to Invited · View`);
        res.json({ success: true, lockedCount });
    }
    catch (error) {
        console.error('Admin bulk lock error:', error);
        res.status(500).json({ error: 'Failed to lock legacy workspaces' });
    }
});
app.patch('/api/admin/workspaces/:roomId', requireAuth, requireAdmin, async (req, res) => {
    try {
        const roomId = Array.isArray(req.params.roomId) ? req.params.roomId[0] : req.params.roomId;
        const updates = {};
        if (req.body?.shareVisibility === 'signed-in' || req.body?.shareVisibility === 'invited') {
            updates.shareVisibility = req.body.shareVisibility;
        }
        if (req.body?.shareRole === 'editor' || req.body?.shareRole === 'viewer') {
            updates.shareRole = req.body.shareRole;
        }
        if (Array.isArray(req.body?.invitedEmails)) {
            updates.invitedEmails = req.body.invitedEmails;
        }
        const updated = await Room_1.RoomModel.findOneAndUpdate({ roomId }, { $set: updates }, { new: true });
        if (!updated) {
            res.status(404).json({ error: 'Workspace not found' });
            return;
        }
        const isLocked = updated.shareVisibility === 'invited' && updated.shareRole === 'viewer';
        await recordAuditLog(req.user, isLocked ? 'lock_workspace' : 'unlock_workspace', 'workspace', updated.roomId, updated.name || 'Untitled Workspace', `Set sharing to ${updated.shareVisibility} (${updated.shareRole})`);
        res.json({
            success: true,
            shareVisibility: updated.shareVisibility,
            shareRole: updated.shareRole
        });
    }
    catch (error) {
        console.error('Admin workspace update error:', error);
        res.status(500).json({ error: 'Failed to update workspace' });
    }
});
app.delete('/api/admin/workspaces/:roomId', requireAuth, requireAdmin, async (req, res) => {
    try {
        const roomId = Array.isArray(req.params.roomId) ? req.params.roomId[0] : req.params.roomId;
        const deleted = await Room_1.RoomModel.findOneAndDelete({ roomId });
        if (!deleted) {
            res.status(404).json({ error: 'Workspace not found' });
            return;
        }
        closeRoomSockets(roomId);
        await recordAuditLog(req.user, 'delete_workspace', 'workspace', roomId, deleted.name || 'Untitled Workspace', 'Permanently deleted workspace and closed active sockets');
        res.json({ success: true });
    }
    catch (error) {
        console.error('Admin workspace delete error:', error);
        res.status(500).json({ error: 'Failed to delete workspace' });
    }
});
app.put('/api/admin/settings', requireAuth, requireAdmin, async (req, res) => {
    try {
        const settings = await getSystemSettings();
        const prevAnnouncement = settings.announcementText || '';
        const changedFields = [];
        if (typeof req.body?.announcementText === 'string') {
            const nextText = req.body.announcementText.trim().slice(0, 280);
            if (nextText !== prevAnnouncement)
                changedFields.push(nextText ? 'announcement updated' : 'announcement cleared');
            settings.announcementText = nextText;
        }
        if (typeof req.body?.announcementType === 'string') {
            settings.announcementType = normalizeAnnouncementStyle(req.body.announcementType);
        }
        if (req.body?.announcementAudience === 'all' || req.body?.announcementAudience === 'free' || req.body?.announcementAudience === 'admins') {
            settings.announcementAudience = req.body.announcementAudience;
        }
        if (req.body?.announcementExpiresAt !== undefined) {
            settings.announcementExpiresAt = req.body.announcementExpiresAt ? new Date(req.body.announcementExpiresAt) : null;
        }
        if ((settings.announcementText || '').trim() && settings.announcementText !== prevAnnouncement) {
            const currentHistory = Array.isArray(settings.announcementHistory) ? [...settings.announcementHistory] : [];
            currentHistory.push({
                text: settings.announcementText,
                style: normalizeAnnouncementStyle(settings.announcementType),
                audience: settings.announcementAudience || 'all',
                expiresAt: settings.announcementExpiresAt || null,
                authorName: req.user.name,
                authorEmail: maskEmailAddress(req.user.email),
                createdAt: new Date()
            });
            settings.set('announcementHistory', currentHistory.slice(-20));
        }
        if (typeof req.body?.pauseNewSignups === 'boolean' && req.body.pauseNewSignups !== settings.pauseNewSignups) {
            settings.pauseNewSignups = req.body.pauseNewSignups;
            changedFields.push(`pauseNewSignups=${req.body.pauseNewSignups}`);
        }
        if (typeof req.body?.pauseRoomCreation === 'boolean' && req.body.pauseRoomCreation !== settings.pauseRoomCreation) {
            settings.pauseRoomCreation = req.body.pauseRoomCreation;
            changedFields.push(`pauseRoomCreation=${req.body.pauseRoomCreation}`);
        }
        if (typeof req.body?.maintenanceMode === 'boolean' && req.body.maintenanceMode !== settings.maintenanceMode) {
            settings.maintenanceMode = req.body.maintenanceMode;
            changedFields.push(`maintenanceMode=${req.body.maintenanceMode}`);
        }
        if (typeof req.body?.baseWorkspaceLimit === 'number' && Number.isFinite(req.body.baseWorkspaceLimit)) {
            settings.baseWorkspaceLimit = Math.max(1, Math.min(20, Math.floor(req.body.baseWorkspaceLimit)));
            changedFields.push(`baseWorkspaceLimit=${settings.baseWorkspaceLimit}`);
        }
        if (typeof req.body?.maxInviteBonus === 'number' && Number.isFinite(req.body.maxInviteBonus)) {
            settings.maxInviteBonus = Math.max(0, Math.min(10, Math.floor(req.body.maxInviteBonus)));
            changedFields.push(`maxInviteBonus=${settings.maxInviteBonus}`);
        }
        if (typeof req.body?.freeTotalStorageMb === 'number' && Number.isFinite(req.body.freeTotalStorageMb)) {
            settings.freeTotalStorageMb = Math.max(1, Math.min(500, Math.floor(req.body.freeTotalStorageMb)));
            changedFields.push(`freeTotalStorageMb=${settings.freeTotalStorageMb}`);
        }
        if (typeof req.body?.plusTotalStorageMb === 'number' && Number.isFinite(req.body.plusTotalStorageMb)) {
            settings.plusTotalStorageMb = Math.max(settings.freeTotalStorageMb || 10, Math.min(5000, Math.floor(req.body.plusTotalStorageMb)));
            changedFields.push(`plusTotalStorageMb=${settings.plusTotalStorageMb}`);
        }
        settings.quotaTierVersion = 2;
        await settings.save();
        await recordAuditLog(req.user, changedFields.some((c) => c.startsWith('announcement')) ? 'update_announcement' : 'update_settings', 'system', 'global', 'Platform Settings', changedFields.join(', ') || 'Updated configuration');
        const limits = getEffectiveLimits(settings);
        const expiresAt = settings.announcementExpiresAt ? new Date(settings.announcementExpiresAt) : null;
        res.json({
            systemSettings: {
                announcementText: settings.announcementText || '',
                announcementType: normalizeAnnouncementStyle(settings.announcementType),
                announcementAudience: settings.announcementAudience || 'all',
                announcementExpiresAt: expiresAt ? expiresAt.toISOString() : null,
                announcementHistory: (settings.announcementHistory || []).slice(-8).reverse(),
                pauseNewSignups: Boolean(settings.pauseNewSignups),
                pauseRoomCreation: Boolean(settings.pauseRoomCreation),
                maintenanceMode: Boolean(settings.maintenanceMode),
                baseWorkspaceLimit: limits.baseWorkspaceLimit,
                maxInviteBonus: limits.maxInviteBonus,
                freeTotalStorageMb: limits.freeTotalStorageMb,
                plusTotalStorageMb: limits.plusTotalStorageMb
            }
        });
    }
    catch (error) {
        console.error('Admin settings error:', error);
        res.status(500).json({ error: 'Failed to save system settings' });
    }
});
app.post('/api/admin/audit/reveal-email', requireAuth, requireAdmin, async (req, res) => {
    try {
        const targetType = req.body?.targetType === 'workspace' ? 'workspace' : 'user';
        const targetId = typeof req.body?.targetId === 'string' ? req.body.targetId.trim() : '';
        if (!targetId) {
            res.status(400).json({ error: 'Target ID is required' });
            return;
        }
        let email = '';
        let label = targetId;
        if (targetType === 'user') {
            if (!mongoose_1.default.Types.ObjectId.isValid(targetId)) {
                res.status(400).json({ error: 'Invalid user ID' });
                return;
            }
            const targetUser = await User_1.UserModel.findById(targetId).select('name email');
            if (!targetUser) {
                res.status(404).json({ error: 'User not found' });
                return;
            }
            email = targetUser.email;
            label = targetUser.name;
        }
        else {
            const room = await Room_1.RoomModel.findOne({ roomId: targetId }).populate('createdBy', 'name email');
            if (!room) {
                res.status(404).json({ error: 'Workspace not found' });
                return;
            }
            const ownerDoc = room.createdBy;
            email = ownerDoc?.email || '';
            label = `${room.name || 'Untitled'} (${ownerDoc?.name || 'Owner'})`;
        }
        await recordAuditLog(req.user, 'reveal_email', targetType, targetId, label, `Revealed unmasked email address (${maskEmailAddress(email)})`);
        res.json({ email });
    }
    catch (error) {
        console.error('Audit reveal email error:', error);
        res.status(500).json({ error: 'Failed to reveal email' });
    }
});
app.get('/api/admin/audit-logs', requireAuth, requireAdmin, async (req, res) => {
    try {
        const page = Math.max(1, Number(req.query.page) || 1);
        const limit = Math.max(5, Math.min(50, Number(req.query.limit) || 25));
        const action = typeof req.query.action === 'string' ? req.query.action.trim() : '';
        const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
        const filter = {};
        if (action && action !== 'all') {
            filter.action = action;
        }
        if (q) {
            const rx = new RegExp(escapeRegex(q), 'i');
            filter.$or = [{ actorName: rx }, { actorEmail: rx }, { targetLabel: rx }, { details: rx }];
        }
        const [total, logs] = await Promise.all([
            AuditLog_1.AuditLogModel.countDocuments(filter),
            AuditLog_1.AuditLogModel.find(filter)
                .sort({ createdAt: -1 })
                .skip((page - 1) * limit)
                .limit(limit)
        ]);
        res.json({
            logs: logs.map((l) => ({
                id: l._id.toString(),
                actorName: l.actorName,
                actorEmail: maskEmailAddress(l.actorEmail),
                action: l.action,
                targetType: l.targetType,
                targetId: l.targetId,
                targetLabel: l.targetLabel,
                details: l.details,
                createdAt: l.get('createdAt')
            })),
            total,
            page,
            totalPages: Math.max(1, Math.ceil(total / limit))
        });
    }
    catch (error) {
        console.error('Audit logs error:', error);
        res.status(500).json({ error: 'Failed to load audit logs' });
    }
});
wss.on('connection', (ws) => {
    let currentRoom = '';
    ws.on('message', async (messageAsString) => {
        const data = JSON.parse(messageAsString.toString());
        if (data.type === 'join') {
            currentRoom = typeof data.roomId === 'string' ? data.roomId.trim() : '';
            if (!currentRoom) {
                ws.close();
                return;
            }
            let userName = data.userName || 'User';
            let userPicture = data.userPicture || '';
            let role = 'editor';
            let isOwnerUser = false;
            let isGuestUser = false;
            let resolvedUserId = '';
            let resolvedEmail = '';
            let waitingInLobby = false;
            if (!data.token) {
                ws.close();
                return;
            }
            try {
                const decoded = jsonwebtoken_1.default.verify(data.token, JWT_SECRET);
                const [settings, roomDoc] = await Promise.all([
                    getSystemSettings(),
                    Room_1.RoomModel.findOne({ roomId: currentRoom }).select('roomId mode createdBy shareVisibility shareRole invitedEmails interview')
                ]);
                if (!roomDoc) {
                    if (ws.readyState === ws_1.WebSocket.OPEN) {
                        ws.send(JSON.stringify({ type: 'room_error', error: 'Workspace not found' }));
                    }
                    ws.close();
                    return;
                }
                if (decoded.isGuest) {
                    if (settings.maintenanceMode) {
                        if (ws.readyState === ws_1.WebSocket.OPEN) {
                            ws.send(JSON.stringify({ type: 'room_error', error: 'CoSync is in maintenance mode.' }));
                        }
                        ws.close();
                        return;
                    }
                    const access = getUserRoomAccess(roomDoc, decoded);
                    if (!access.allowed) {
                        if (ws.readyState === ws_1.WebSocket.OPEN) {
                            ws.send(JSON.stringify({ type: 'room_error', error: 'Guest access denied' }));
                        }
                        ws.close();
                        return;
                    }
                    userName = decoded.name || userName;
                    userPicture = '';
                    role = access.role;
                    isOwnerUser = false;
                    isGuestUser = true;
                    resolvedUserId = decoded.userId;
                    resolvedEmail = decoded.email || '';
                    socketUserIds.set(ws, resolvedUserId);
                }
                else {
                    const dbUser = await User_1.UserModel.findById(decoded.userId).select('role email isSuspended name picture');
                    if (!dbUser) {
                        ws.close();
                        return;
                    }
                    const adminFlag = isAdminRecord(dbUser);
                    if (dbUser.isSuspended && (dbUser.email || '').trim().toLowerCase() !== SUPER_ADMIN_EMAIL) {
                        if (ws.readyState === ws_1.WebSocket.OPEN) {
                            ws.send(JSON.stringify({ type: 'room_error', error: 'Your account has been suspended.' }));
                        }
                        ws.close();
                        return;
                    }
                    if (settings.maintenanceMode && !adminFlag) {
                        if (ws.readyState === ws_1.WebSocket.OPEN) {
                            ws.send(JSON.stringify({ type: 'room_error', error: 'CoSync is in maintenance mode.' }));
                        }
                        ws.close();
                        return;
                    }
                    userName = dbUser.name || decoded.name || userName;
                    userPicture = dbUser.picture || decoded.picture || userPicture;
                    const access = getUserRoomAccess(roomDoc, { ...decoded, email: dbUser.email, isAdmin: adminFlag });
                    if (!access.allowed) {
                        if (ws.readyState === ws_1.WebSocket.OPEN) {
                            ws.send(JSON.stringify({ type: 'room_error', error: 'Access denied' }));
                        }
                        ws.close();
                        return;
                    }
                    resolvedUserId = dbUser._id.toString();
                    resolvedEmail = dbUser.email || '';
                    socketUserIds.set(ws, resolvedUserId);
                    User_1.UserModel.updateOne({ _id: dbUser._id }, { $set: { lastActiveAt: new Date() } }).catch(() => { });
                    role = access.role;
                    isOwnerUser = access.isOwner;
                }
                if (roomDoc.mode === 'interview' && !isOwnerUser) {
                    const admittedList = Array.isArray(roomDoc.interview?.admittedUserIds) ? roomDoc.interview.admittedUserIds : [];
                    if (roomDoc.interview?.requireLobby &&
                        roomDoc.interview?.status !== 'ended' &&
                        !admittedList.includes(resolvedUserId)) {
                        waitingInLobby = true;
                    }
                }
            }
            catch {
                ws.close();
                return;
            }
            const existingLobby = lobbyClients.get(currentRoom);
            if (existingLobby && existingLobby.has(ws)) {
                existingLobby.delete(ws);
                broadcastLobbyUpdate(currentRoom);
            }
            if (waitingInLobby) {
                if (!lobbyClients.has(currentRoom)) {
                    lobbyClients.set(currentRoom, new Map());
                }
                lobbyClients.get(currentRoom).set(ws, {
                    id: crypto_1.default.randomUUID(),
                    userId: resolvedUserId,
                    name: userName,
                    email: isGuestUser ? 'Guest' : resolvedEmail,
                    joinedAt: new Date().toISOString()
                });
                if (ws.readyState === ws_1.WebSocket.OPEN) {
                    ws.send(JSON.stringify({ type: 'interview_lobby_status', status: 'waiting' }));
                }
                broadcastLobbyUpdate(currentRoom);
                return;
            }
            if (!rooms.has(currentRoom)) {
                rooms.set(currentRoom, new Map());
            }
            const userData = {
                id: crypto_1.default.randomUUID(),
                name: userName,
                color: getRandomColor(),
                picture: userPicture,
                voiceJoined: false,
                isMuted: true,
                role,
                isOwner: isOwnerUser,
                isGuest: isGuestUser
            };
            rooms.get(currentRoom).set(ws, userData);
            if (ws.readyState === ws_1.WebSocket.OPEN) {
                ws.send(JSON.stringify({
                    type: 'welcome',
                    selfId: userData.id
                }));
                if (isOwnerUser) {
                    const waitingCandidates = getLobbyListForRoom(currentRoom);
                    if (waitingCandidates.length > 0) {
                        ws.send(JSON.stringify({
                            type: 'interview_lobby_update',
                            waitingCandidates
                        }));
                    }
                }
            }
            broadcastRoomUsers(currentRoom);
        }
        else if (data.type === 'code_change') {
            const roomClients = rooms.get(currentRoom);
            const sender = roomClients?.get(ws);
            if (sender?.role === 'viewer')
                return;
            if (roomClients) {
                roomClients.forEach((userData, client) => {
                    if (client !== ws && client.readyState === ws_1.WebSocket.OPEN) {
                        client.send(JSON.stringify({
                            type: 'code_change',
                            fileId: data.fileId,
                            content: data.content
                        }));
                    }
                });
            }
            const saveKey = `${currentRoom}:${data.fileId}`;
            const existing = pendingSaves.get(saveKey);
            if (existing) {
                clearTimeout(existing.timer);
            }
            const timer = setTimeout(() => {
                flushFileSave(saveKey);
            }, 800);
            pendingSaves.set(saveKey, {
                timer,
                roomId: currentRoom,
                fileId: data.fileId,
                content: data.content
            });
        }
        else if (data.type === 'save_file') {
            const roomClients = rooms.get(currentRoom);
            const sender = roomClients?.get(ws);
            if (sender?.role === 'viewer')
                return;
            const saveKey = `${currentRoom}:${data.fileId}`;
            if (pendingSaves.has(saveKey)) {
                await flushFileSave(saveKey);
            }
            else {
                try {
                    await Room_1.RoomModel.updateOne({ roomId: currentRoom, "files.id": data.fileId }, { $set: { "files.$.content": data.content, lastEditedAt: new Date() } });
                    if (ws.readyState === ws_1.WebSocket.OPEN) {
                        ws.send(JSON.stringify({ type: 'file_saved', fileId: data.fileId }));
                    }
                }
                catch (error) {
                    console.error("Failed to save to database:", error);
                }
            }
        }
        else if (data.type === 'active_file') {
            const roomClients = rooms.get(currentRoom);
            if (roomClients) {
                const sender = roomClients.get(ws);
                if (sender) {
                    sender.activeFile = typeof data.fileName === 'string' ? data.fileName : '';
                    sender.activeFileId = typeof data.fileId === 'string' ? data.fileId : '';
                    sender.activeLine = typeof data.line === 'number' ? data.line : 1;
                    broadcastRoomUsers(currentRoom);
                }
            }
        }
        else if (data.type === 'voice_state') {
            const roomClients = rooms.get(currentRoom);
            if (roomClients) {
                const sender = roomClients.get(ws);
                if (sender) {
                    sender.voiceJoined = Boolean(data.voiceJoined);
                    sender.isMuted = data.isMuted !== false;
                    broadcastRoomUsers(currentRoom);
                }
            }
        }
        else if (data.type === 'voice_signal') {
            const roomClients = rooms.get(currentRoom);
            if (roomClients) {
                const sender = roomClients.get(ws);
                if (!sender)
                    return;
                roomClients.forEach((userData, client) => {
                    if (userData.id === data.targetId && client.readyState === ws_1.WebSocket.OPEN) {
                        client.send(JSON.stringify({
                            type: 'voice_signal',
                            fromId: sender.id,
                            signal: data.signal
                        }));
                    }
                });
            }
        }
        else if (data.type === 'typing') {
            const roomClients = rooms.get(currentRoom);
            const sender = roomClients?.get(ws);
            if (sender?.role === 'viewer')
                return;
            if (roomClients) {
                roomClients.forEach((userData, client) => {
                    if (client !== ws && client.readyState === ws_1.WebSocket.OPEN) {
                        client.send(JSON.stringify({
                            type: 'user_typing',
                            fileId: data.fileId,
                            userName: sender?.name || data.userName || 'Someone'
                        }));
                    }
                });
            }
        }
        else if (data.type === 'interview_activity') {
            const roomClients = rooms.get(currentRoom);
            const sender = roomClients?.get(ws);
            if (!sender || sender.isOwner)
                return;
            const eventType = typeof data.eventType === 'string' ? data.eventType.slice(0, 40) : 'signal';
            const detail = typeof data.detail === 'string' ? data.detail.slice(0, 160) : 'Candidate activity';
            const roomDoc = await Room_1.RoomModel.findOne({ roomId: currentRoom, mode: 'interview' }).select('createdBy');
            if (roomDoc) {
                const entry = await appendInterviewActivity(currentRoom, roomDoc.createdBy, eventType, detail, sender.name);
                if (entry) {
                    broadcastToRoom(currentRoom, { type: 'interview_activity_logged', entry }, { ownersOnly: true });
                }
            }
        }
    });
    ws.on('close', () => {
        socketUserIds.delete(ws);
        if (currentRoom && lobbyClients.has(currentRoom)) {
            const roomLobby = lobbyClients.get(currentRoom);
            if (roomLobby.delete(ws)) {
                if (roomLobby.size === 0) {
                    lobbyClients.delete(currentRoom);
                }
                broadcastLobbyUpdate(currentRoom);
            }
        }
        if (currentRoom && rooms.has(currentRoom)) {
            const roomClients = rooms.get(currentRoom);
            roomClients.delete(ws);
            if (roomClients.size === 0) {
                for (const saveKey of Array.from(pendingSaves.keys())) {
                    if (saveKey.startsWith(`${currentRoom}:`)) {
                        flushFileSave(saveKey);
                    }
                }
                rooms.delete(currentRoom);
            }
            else {
                broadcastRoomUsers(currentRoom);
            }
        }
    });
});
const PORT = process.env.PORT || 3003;
server.listen(PORT, () => {
    console.log(`Server is listening on port ${PORT}`);
});
