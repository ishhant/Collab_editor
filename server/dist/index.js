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
const app = (0, express_1.default)();
app.use((0, cors_1.default)());
app.use(express_1.default.json({ limit: '12mb' }));
const MONGODB_URI = process.env.MONGODB_URI || '';
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const GITHUB_CLIENT_ID = process.env.GITHUB_CLIENT_ID || '';
const GITHUB_CLIENT_SECRET = process.env.GITHUB_CLIENT_SECRET || '';
const JWT_SECRET = process.env.JWT_SECRET || 'cosync-dev-secret-change-in-production';
const googleClient = new google_auth_library_1.OAuth2Client(GOOGLE_CLIENT_ID);
const MAX_IMPORT_BYTES = 10 * 1024 * 1024;
const MAX_SINGLE_FILE_BYTES = 1024 * 1024;
const BASE_WORKSPACES_LIMIT = 2;
const MAX_REFERRAL_BONUS = 3;
const WORKSPACE_NAME_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9-_ ]{0,39}$/;
const SAMPLE_WORKSPACE_FILES = [
    {
        name: 'README.md',
        type: 'file',
        language: 'markdown',
        content: '# Try Editing with a Friend\n\nWelcome to your live collaborative playground!\n\n1. Click Share (top right) and copy the invite link for a friend.\n2. Open app.js and click Run to see live JavaScript console output.\n3. Join Voice chat, hold Space (or Alt+Space) to speak, and test Follow Speaker!\n'
    },
    {
        name: 'app.js',
        type: 'file',
        language: 'javascript',
        content: 'function greetCollaborator(name) {\n  return `Hello ${name}, edits sync live across every screen!`;\n}\n\nconsole.log(greetCollaborator("Team"));\nconsole.log("Click Run anytime to test changes!");\n'
    },
    {
        name: 'index.html',
        type: 'file',
        language: 'html',
        content: '<div class="welcome-card">\n  <h1>CoSync Live Playground</h1>\n  <p>Edit this HTML or styles.css and click Run to preview live.</p>\n</div>\n'
    },
    {
        name: 'styles.css',
        type: 'file',
        language: 'css',
        content: 'body {\n  font-family: system-ui, sans-serif;\n  background: #0b0d10;\n  color: #e7ebf2;\n  padding: 24px;\n}\n\n.welcome-card {\n  border: 1px solid #6366f1;\n  border-radius: 10px;\n  padding: 20px;\n}\n'
    }
];
const ensureUserReferralAndLimit = async (userId) => {
    const user = await User_1.UserModel.findById(userId);
    if (!user) {
        return { limit: BASE_WORKSPACES_LIMIT, bonus: 0, referralCode: '', hasCompletedTour: false };
    }
    if (!user.referralCode) {
        user.referralCode = crypto_1.default.randomBytes(4).toString('hex');
        await user.save();
    }
    const bonus = Math.min(MAX_REFERRAL_BONUS, user.referralBonusWorkspaces || 0);
    return {
        limit: BASE_WORKSPACES_LIMIT + bonus,
        bonus,
        referralCode: user.referralCode,
        hasCompletedTour: Boolean(user.hasCompletedTour)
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
    'png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'svg', 'bmp', 'pdf',
    'zip', 'tar', 'gz', 'rar', '7z', 'exe', 'dll', 'so', 'dylib',
    'woff', 'woff2', 'ttf', 'eot', 'otf', 'mp4', 'mp3', 'wav', 'avi', 'mov'
]);
const shouldSkipGitHubPath = (itemPath, size) => {
    const parts = itemPath.split('/');
    if (parts.some((p) => IGNORED_EXACT_NAMES.has(p)))
        return true;
    if (IGNORED_PATH_PREFIXES.some((prefix) => itemPath.startsWith(prefix)))
        return true;
    const ext = itemPath.split('.').pop()?.toLowerCase() || '';
    if (BINARY_EXTENSIONS.has(ext))
        return true;
    if (typeof size === 'number' && size > MAX_SINGLE_FILE_BYTES)
        return true;
    return false;
};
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
mongoose_1.default.connect(MONGODB_URI)
    .then(() => console.log('Connected to MongoDB Successfully!'))
    .catch(err => console.error('MongoDB Connection Error:', err));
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
const getRoomTotalBytes = (files) => {
    let total = 0;
    for (const f of files) {
        if (f.type !== 'folder') {
            total += Buffer.byteLength(f.content || '', 'utf8');
        }
    }
    return total;
};
const getUserRoomAccess = (room, user) => {
    const isOwner = room.createdBy?.toString() === user.userId;
    if (isOwner) {
        return { allowed: true, isOwner: true, role: 'editor' };
    }
    if (room.shareVisibility === 'invited') {
        const allowedEmails = (room.invitedEmails || []).map((e) => e.toLowerCase());
        if (!allowedEmails.includes(user.email.toLowerCase())) {
            return { allowed: false, isOwner: false, role: 'viewer' };
        }
    }
    const role = room.shareRole === 'viewer' ? 'viewer' : 'editor';
    return { allowed: true, isOwner: false, role };
};
const formatRoomSummary = (room) => ({
    roomId: room.roomId,
    name: room.name || 'Untitled Workspace',
    githubRepo: room.githubRepo || '',
    githubBranch: room.githubBranch || '',
    isPinned: Boolean(room.isPinned),
    shareVisibility: room.shareVisibility || 'signed-in',
    shareRole: room.shareRole || 'editor',
    fileCount: room.files.filter((f) => f.type !== 'folder').length,
    totalBytes: getRoomTotalBytes(room.files),
    languages: getRoomLanguages(room.files),
    updatedAt: room.lastEditedAt || room.updatedAt
});
const requireAuth = (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        res.status(401).json({ error: 'Authentication required' });
        return;
    }
    const token = authHeader.split(' ')[1];
    try {
        const decoded = jsonwebtoken_1.default.verify(token, JWT_SECRET);
        req.user = decoded;
        next();
    }
    catch {
        res.status(401).json({ error: 'Invalid or expired token' });
    }
};
app.get('/', (req, res) => {
    res.send('Hello from the CoSync Backend!');
});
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
        const ticket = await googleClient.verifyIdToken({
            idToken: credential,
            audience: GOOGLE_CLIENT_ID
        });
        const payload = ticket.getPayload();
        if (!payload || !payload.sub || !payload.email) {
            res.status(401).json({ error: 'Invalid Google token' });
            return;
        }
        let user = await User_1.UserModel.findOne({ googleId: payload.sub });
        if (!user) {
            const cleanRef = typeof referralCode === 'string' ? referralCode.trim().toLowerCase() : '';
            const referrer = cleanRef ? await User_1.UserModel.findOne({ referralCode: cleanRef }) : null;
            user = await User_1.UserModel.create({
                googleId: payload.sub,
                name: payload.name || payload.email.split('@')[0],
                email: payload.email,
                picture: payload.picture || '',
                referralCode: crypto_1.default.randomBytes(4).toString('hex'),
                referredBy: referrer ? referrer._id : null,
                hasCompletedTour: false
            });
            if (referrer && (referrer.referralBonusWorkspaces || 0) < MAX_REFERRAL_BONUS) {
                referrer.referralBonusWorkspaces = (referrer.referralBonusWorkspaces || 0) + 1;
                await referrer.save();
            }
        }
        else {
            user.name = payload.name || user.name;
            user.picture = payload.picture || user.picture;
            if (!user.referralCode) {
                user.referralCode = crypto_1.default.randomBytes(4).toString('hex');
            }
            await user.save();
        }
        const token = jsonwebtoken_1.default.sign({
            userId: user._id.toString(),
            name: user.name,
            email: user.email,
            picture: user.picture
        }, JWT_SECRET, { expiresIn: '7d' });
        res.json({
            token,
            user: {
                id: user._id.toString(),
                name: user.name,
                email: user.email,
                picture: user.picture,
                referralCode: user.referralCode,
                referralBonusWorkspaces: Math.min(MAX_REFERRAL_BONUS, user.referralBonusWorkspaces || 0),
                hasCompletedTour: Boolean(user.hasCompletedTour)
            }
        });
    }
    catch (error) {
        console.error('Google auth error:', error);
        res.status(401).json({ error: 'Google authentication failed' });
    }
});
app.get('/api/auth/me', requireAuth, async (req, res) => {
    const info = await ensureUserReferralAndLimit(req.user.userId);
    res.json({
        user: {
            id: req.user.userId,
            name: req.user.name,
            email: req.user.email,
            picture: req.user.picture || '',
            referralCode: info.referralCode,
            referralBonusWorkspaces: info.bonus,
            hasCompletedTour: info.hasCompletedTour
        }
    });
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
app.get('/api/rooms', requireAuth, async (req, res) => {
    try {
        const [userRooms, quotaInfo] = await Promise.all([
            Room_1.RoomModel.find({ createdBy: req.user.userId }).sort({ isPinned: -1, lastEditedAt: -1, updatedAt: -1 }),
            ensureUserReferralAndLimit(req.user.userId)
        ]);
        res.json({
            rooms: userRooms.map(formatRoomSummary),
            maxWorkspaces: quotaInfo.limit,
            referralBonusWorkspaces: quotaInfo.bonus,
            maxReferralBonus: MAX_REFERRAL_BONUS,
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
        res.json({
            connected: Boolean(user?.githubAccessToken),
            githubUsername: user?.githubUsername || ''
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
        const user = await User_1.UserModel.findById(req.user.userId).select('githubAccessToken');
        if (!user?.githubAccessToken) {
            res.status(400).json({ error: 'GitHub account is not connected' });
            return;
        }
        const treeData = await githubFetch(`https://api.github.com/repos/${repoFullName}/git/trees/${encodeURIComponent(branch)}?recursive=1`, user.githubAccessToken);
        const allItems = treeData.tree || [];
        let fileCount = 0;
        let totalBytes = 0;
        let skippedCount = 0;
        for (const item of allItems) {
            if (item.type === 'blob') {
                if (shouldSkipGitHubPath(item.path, item.size)) {
                    skippedCount += 1;
                }
                else {
                    fileCount += 1;
                    totalBytes += item.size || 0;
                }
            }
        }
        res.json({
            fileCount,
            totalBytes,
            skippedCount,
            maxBytes: MAX_IMPORT_BYTES,
            exceedsLimit: totalBytes > MAX_IMPORT_BYTES
        });
    }
    catch (error) {
        console.error('GitHub preview error:', error);
        res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to preview repository' });
    }
});
app.post('/api/rooms/import-github', requireAuth, async (req, res) => {
    try {
        const [existingCount, quotaInfo] = await Promise.all([
            Room_1.RoomModel.countDocuments({ createdBy: req.user.userId }),
            ensureUserReferralAndLimit(req.user.userId)
        ]);
        if (existingCount >= quotaInfo.limit) {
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
                if (shouldSkipGitHubPath(item.path, item.size)) {
                    skippedCount += 1;
                }
                else {
                    const itemSize = item.size || 0;
                    totalBytes += itemSize;
                    keptBlobs.push({ path: item.path, sha: item.sha, size: itemSize });
                }
            }
        }
        if (totalBytes > MAX_IMPORT_BYTES) {
            res.status(413).json({ error: 'Repository import exceeds the 10 MB limit.' });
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
        const room = await Room_1.RoomModel.create({
            roomId,
            name: workspaceName,
            createdBy: req.user.userId,
            githubRepo: repoFullName,
            githubBranch: branch,
            githubBaseCommitSha: baseCommitSha,
            lastEditedAt: new Date(),
            files: importedFiles
        });
        res.status(201).json({
            room: formatRoomSummary(room),
            totalBytes,
            skippedCount
        });
    }
    catch (error) {
        console.error('GitHub import error:', error);
        res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to import repository' });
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
            res.status(400).json({ error: 'GitHub not connected' });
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
        res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load git status' });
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
            res.status(400).json({ error: 'GitHub not connected' });
            return;
        }
        const branch = typeof req.body?.branch === 'string' && req.body.branch.trim()
            ? req.body.branch.trim()
            : (room.githubBranch || 'main');
        const refData = await githubFetch(`https://api.github.com/repos/${room.githubRepo}/git/ref/heads/${encodeURIComponent(branch)}`, user.githubAccessToken);
        const treeData = await githubFetch(`https://api.github.com/repos/${room.githubRepo}/git/trees/${encodeURIComponent(branch)}?recursive=1`, user.githubAccessToken);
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
            else if (item.type === 'blob' && !shouldSkipGitHubPath(item.path, item.size)) {
                totalBytes += item.size || 0;
                keptBlobs.push({ path: item.path, sha: item.sha, size: item.size || 0 });
            }
        }
        if (totalBytes > MAX_IMPORT_BYTES) {
            res.status(413).json({ error: 'Repository exceeds the 10 MB limit.' });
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
        res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to pull from GitHub' });
    }
});
app.post('/api/room/:roomId/push-github', requireAuth, async (req, res) => {
    try {
        const roomId = Array.isArray(req.params.roomId) ? req.params.roomId[0] : req.params.roomId;
        const commitMessage = typeof req.body?.commitMessage === 'string' && req.body.commitMessage.trim()
            ? req.body.commitMessage.trim()
            : 'Update from CoSync';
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
            res.status(400).json({ error: 'Connect your GitHub account from the Dashboard first' });
            return;
        }
        const repo = room.githubRepo;
        const branch = room.githubBranch || 'main';
        const token = user.githubAccessToken;
        const refData = await githubFetch(`https://api.github.com/repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`, token);
        const latestCommitSha = refData.object.sha;
        const commitData = await githubFetch(`https://api.github.com/repos/${repo}/git/commits/${latestCommitSha}`, token);
        const baseTreeSha = commitData.tree.sha;
        const editableFiles = room.files.filter((f) => f.type !== 'folder');
        if (editableFiles.length === 0) {
            res.status(400).json({ error: 'No files to push' });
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
        res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to push to GitHub' });
    }
});
app.post('/api/rooms/sample', requireAuth, async (req, res) => {
    try {
        const [existingCount, quotaInfo] = await Promise.all([
            Room_1.RoomModel.countDocuments({ createdBy: req.user.userId }),
            ensureUserReferralAndLimit(req.user.userId)
        ]);
        if (existingCount >= quotaInfo.limit) {
            res.status(403).json({ error: `Workspace limit reached. Maximum ${quotaInfo.limit} workspaces allowed.` });
            return;
        }
        const room = await Room_1.RoomModel.create({
            roomId: crypto_1.default.randomUUID(),
            name: 'Try editing with a friend',
            createdBy: req.user.userId,
            lastEditedAt: new Date(),
            files: SAMPLE_WORKSPACE_FILES.map((f) => ({
                id: crypto_1.default.randomUUID(),
                name: f.name,
                type: f.type,
                language: f.language,
                content: f.content
            }))
        });
        res.status(201).json({ room: formatRoomSummary(room) });
    }
    catch (error) {
        console.error('Error creating sample room:', error);
        res.status(500).json({ error: 'Failed to create sample workspace' });
    }
});
app.post('/api/rooms', requireAuth, async (req, res) => {
    try {
        const [existingCount, quotaInfo] = await Promise.all([
            Room_1.RoomModel.countDocuments({ createdBy: req.user.userId }),
            ensureUserReferralAndLimit(req.user.userId)
        ]);
        if (existingCount >= quotaInfo.limit) {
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
            totalBytes += Buffer.byteLength(content, 'utf8');
            if (totalBytes > MAX_IMPORT_BYTES) {
                res.status(413).json({ error: 'Workspace files exceed the 10 MB limit.' });
                return;
            }
            sanitizedFiles.push({
                id: crypto_1.default.randomUUID(),
                name: cleanPath,
                type: itemType,
                language: itemType === 'folder' ? 'text' : detectLanguage(cleanPath),
                content
            });
        }
        const roomId = crypto_1.default.randomUUID();
        const room = await Room_1.RoomModel.create({
            roomId,
            name: rawName,
            createdBy: req.user.userId,
            lastEditedAt: new Date(),
            files: sanitizedFiles
        });
        res.status(201).json({
            room: formatRoomSummary(room)
        });
    }
    catch (error) {
        console.error('Error creating room:', error);
        res.status(500).json({ error: 'Failed to create workspace' });
    }
});
app.post('/api/rooms/:roomId/duplicate', requireAuth, async (req, res) => {
    try {
        const [existingCount, quotaInfo] = await Promise.all([
            Room_1.RoomModel.countDocuments({ createdBy: req.user.userId }),
            ensureUserReferralAndLimit(req.user.userId)
        ]);
        if (existingCount >= quotaInfo.limit) {
            res.status(403).json({ error: `Workspace limit reached. Maximum ${quotaInfo.limit} workspaces allowed.` });
            return;
        }
        const roomId = Array.isArray(req.params.roomId) ? req.params.roomId[0] : req.params.roomId;
        const source = await Room_1.RoomModel.findOne({ roomId, createdBy: req.user.userId });
        if (!source) {
            res.status(404).json({ error: 'Workspace not found' });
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
            name: copyName,
            createdBy: req.user.userId,
            githubRepo: source.githubRepo,
            githubBranch: source.githubBranch,
            githubBaseCommitSha: source.githubBaseCommitSha,
            lastEditedAt: new Date(),
            files: clonedFiles
        });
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
            res.status(404).json({ error: 'Only the workspace owner can regenerate the invite link' });
            return;
        }
        const newRoomId = crypto_1.default.randomUUID();
        room.roomId = newRoomId;
        await room.save();
        res.json({ roomId: newRoomId });
    }
    catch (error) {
        console.error('Error regenerating link:', error);
        res.status(500).json({ error: 'Failed to regenerate invite link' });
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
        res.json({ success: true });
    }
    catch (error) {
        console.error('Error deleting room:', error);
        res.status(500).json({ error: 'Failed to delete workspace' });
    }
});
app.get('/api/room/:roomId', requireAuth, async (req, res) => {
    try {
        const roomId = Array.isArray(req.params.roomId) ? req.params.roomId[0] : req.params.roomId;
        const room = await Room_1.RoomModel.findOne({ roomId });
        if (!room) {
            res.status(404).json({ error: 'Workspace not found or you do not have access.' });
            return;
        }
        const access = getUserRoomAccess(room, req.user);
        if (!access.allowed) {
            res.status(403).json({ error: 'You do not have access to this workspace. Ask the owner to invite your email.' });
            return;
        }
        res.json({
            roomId: room.roomId,
            name: room.name,
            githubRepo: room.githubRepo,
            githubBranch: room.githubBranch,
            files: room.files,
            isOwner: access.isOwner,
            userRole: access.role,
            shareVisibility: room.shareVisibility || 'signed-in',
            shareRole: room.shareRole || 'editor',
            invitedEmails: access.isOwner ? (room.invitedEmails || []) : []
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
        const nextTotalBytes = getRoomTotalBytes(room.files) + Buffer.byteLength(initialContent, 'utf8');
        if (nextTotalBytes > MAX_IMPORT_BYTES) {
            res.status(413).json({ error: 'Workspace size cannot exceed 10 MB' });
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
const server = http_1.default.createServer(app);
const wss = new ws_1.WebSocketServer({ server });
const rooms = new Map();
const pendingSaves = new Map();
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
    const colors = ['#e06c75', '#98c379', '#d19a66', '#61afef', '#c678dd', '#56b6c2'];
    return colors[Math.floor(Math.random() * colors.length)];
};
const broadcastRoomUsers = (roomId) => {
    const roomClients = rooms.get(roomId);
    if (!roomClients)
        return;
    const users = Array.from(roomClients.values());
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
wss.on('connection', (ws) => {
    let currentRoom = '';
    ws.on('message', async (messageAsString) => {
        const data = JSON.parse(messageAsString.toString());
        if (data.type === 'join') {
            currentRoom = data.roomId;
            let userName = data.userName || 'User';
            let userPicture = data.userPicture || '';
            let role = 'editor';
            if (data.token) {
                try {
                    const decoded = jsonwebtoken_1.default.verify(data.token, JWT_SECRET);
                    userName = decoded.name || userName;
                    userPicture = decoded.picture || userPicture;
                    const roomDoc = await Room_1.RoomModel.findOne({ roomId: currentRoom }).select('createdBy shareVisibility shareRole invitedEmails');
                    if (roomDoc) {
                        const access = getUserRoomAccess(roomDoc, decoded);
                        if (!access.allowed) {
                            ws.close();
                            return;
                        }
                        role = access.role;
                    }
                }
                catch {
                }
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
                role
            };
            rooms.get(currentRoom).set(ws, userData);
            if (ws.readyState === ws_1.WebSocket.OPEN) {
                ws.send(JSON.stringify({
                    type: 'welcome',
                    selfId: userData.id
                }));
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
    });
    ws.on('close', () => {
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
