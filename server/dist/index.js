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
app.use(express_1.default.json());
const MONGODB_URI = process.env.MONGODB_URI || '';
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const GITHUB_CLIENT_ID = process.env.GITHUB_CLIENT_ID || '';
const GITHUB_CLIENT_SECRET = process.env.GITHUB_CLIENT_SECRET || '';
const JWT_SECRET = process.env.JWT_SECRET || 'cosync-dev-secret-change-in-production';
const googleClient = new google_auth_library_1.OAuth2Client(GOOGLE_CLIENT_ID);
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
const MAX_IMPORT_BYTES = 10 * 1024 * 1024;
const MAX_SINGLE_FILE_BYTES = 1024 * 1024;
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
        throw new Error(data.message || `GitHub API error (${res.status})`);
    }
    return data;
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
        const { credential } = req.body;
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
            user = await User_1.UserModel.create({
                googleId: payload.sub,
                name: payload.name || payload.email.split('@')[0],
                email: payload.email,
                picture: payload.picture || ''
            });
        }
        else {
            user.name = payload.name || user.name;
            user.picture = payload.picture || user.picture;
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
                picture: user.picture
            }
        });
    }
    catch (error) {
        console.error('Google auth error:', error);
        res.status(401).json({ error: 'Google authentication failed' });
    }
});
app.get('/api/auth/me', requireAuth, (req, res) => {
    res.json({
        user: {
            id: req.user.userId,
            name: req.user.name,
            email: req.user.email,
            picture: req.user.picture || ''
        }
    });
});
app.get('/api/rooms', requireAuth, async (req, res) => {
    try {
        const userRooms = await Room_1.RoomModel.find({ createdBy: req.user.userId })
            .sort({ updatedAt: -1 })
            .select('roomId name githubRepo githubBranch files createdAt updatedAt');
        res.json({
            rooms: userRooms.map((room) => ({
                roomId: room.roomId,
                name: room.name || 'Untitled Workspace',
                githubRepo: room.githubRepo || '',
                githubBranch: room.githubBranch || '',
                fileCount: room.files.filter((f) => f.type !== 'folder').length,
                languages: getRoomLanguages(room.files),
                updatedAt: room.updatedAt
            }))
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
            res.status(400).json({ error: 'GitHub account is not connected' });
            return;
        }
        const repos = await githubFetch('https://api.github.com/user/repos?sort=updated&per_page=50&affiliation=owner,collaborator', user.githubAccessToken);
        res.json({
            repos: (Array.isArray(repos) ? repos : []).map((r) => ({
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
        res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to fetch repositories' });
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
        const existingCount = await Room_1.RoomModel.countDocuments({ createdBy: req.user.userId });
        if (existingCount >= 2) {
            res.status(403).json({ error: 'Workspace limit reached. Maximum 2 workspaces allowed per account.' });
            return;
        }
        const repoFullName = typeof req.body?.repoFullName === 'string' ? req.body.repoFullName.trim() : '';
        const branch = typeof req.body?.branch === 'string' && req.body.branch.trim() ? req.body.branch.trim() : 'main';
        const rawName = typeof req.body?.workspaceName === 'string' ? req.body.workspaceName.trim() : '';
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
        const workspaceName = rawName ? rawName.slice(0, 40) : (repoFullName.split('/')[1] || repoFullName).slice(0, 40);
        const roomId = crypto_1.default.randomUUID();
        const room = await Room_1.RoomModel.create({
            roomId,
            name: workspaceName,
            createdBy: req.user.userId,
            githubRepo: repoFullName,
            githubBranch: branch,
            files: importedFiles
        });
        res.status(201).json({
            room: {
                roomId: room.roomId,
                name: room.name,
                githubRepo: room.githubRepo,
                githubBranch: room.githubBranch,
                fileCount: keptBlobs.length,
                languages: getRoomLanguages(room.files),
                updatedAt: room.updatedAt
            },
            totalBytes,
            skippedCount
        });
    }
    catch (error) {
        console.error('GitHub import error:', error);
        res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to import repository' });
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
app.post('/api/rooms', requireAuth, async (req, res) => {
    try {
        const existingCount = await Room_1.RoomModel.countDocuments({ createdBy: req.user.userId });
        if (existingCount >= 2) {
            res.status(403).json({ error: 'Workspace limit reached. Maximum 2 workspaces allowed per account.' });
            return;
        }
        const rawName = req.body?.name;
        const workspaceName = typeof rawName === 'string' && rawName.trim()
            ? rawName.trim().slice(0, 40)
            : 'Untitled Workspace';
        const roomId = crypto_1.default.randomUUID();
        const room = await Room_1.RoomModel.create({
            roomId,
            name: workspaceName,
            createdBy: req.user.userId,
            files: []
        });
        res.status(201).json({
            room: {
                roomId: room.roomId,
                name: room.name,
                githubRepo: room.githubRepo || '',
                githubBranch: room.githubBranch || '',
                fileCount: 0,
                languages: [],
                updatedAt: room.updatedAt
            }
        });
    }
    catch (error) {
        console.error('Error creating room:', error);
        res.status(500).json({ error: 'Failed to create workspace' });
    }
});
app.patch('/api/rooms/:roomId', requireAuth, async (req, res) => {
    try {
        const roomId = Array.isArray(req.params.roomId) ? req.params.roomId[0] : req.params.roomId;
        const rawName = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 40) : '';
        if (!rawName) {
            res.status(400).json({ error: 'Workspace name is required' });
            return;
        }
        const updated = await Room_1.RoomModel.findOneAndUpdate({ roomId, createdBy: req.user.userId }, { $set: { name: rawName } }, { new: true });
        if (!updated) {
            res.status(404).json({ error: 'Workspace not found or unauthorized' });
            return;
        }
        res.json({
            room: {
                roomId: updated.roomId,
                name: updated.name,
                githubRepo: updated.githubRepo || '',
                githubBranch: updated.githubBranch || '',
                fileCount: updated.files.filter((f) => f.type !== 'folder').length,
                languages: getRoomLanguages(updated.files),
                updatedAt: updated.updatedAt
            }
        });
    }
    catch (error) {
        console.error('Error renaming room:', error);
        res.status(500).json({ error: 'Failed to rename workspace' });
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
        let room = await Room_1.RoomModel.findOne({ roomId });
        if (!room) {
            const existingCount = await Room_1.RoomModel.countDocuments({ createdBy: req.user.userId });
            if (existingCount >= 2) {
                res.status(403).json({ error: 'Workspace limit reached. Maximum 2 workspaces allowed per account.' });
                return;
            }
            room = await Room_1.RoomModel.create({
                roomId,
                name: 'Untitled Workspace',
                createdBy: req.user.userId,
                files: []
            });
        }
        res.json(room);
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
        const duplicate = room.files.some((f) => f.name.toLowerCase() === rawName.toLowerCase() && f.type === itemType);
        if (duplicate) {
            res.status(409).json({ error: `${itemType === 'folder' ? 'Folder' : 'File'} already exists` });
            return;
        }
        const initialContent = itemType === 'folder' || typeof req.body?.content !== 'string' ? '' : req.body.content;
        const newItem = {
            id: crypto_1.default.randomUUID(),
            name: rawName,
            type: itemType,
            language: itemType === 'folder' ? 'text' : detectLanguage(rawName),
            content: initialContent
        };
        room.files.push(newItem);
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
        const target = room.files.find((f) => f.id === fileId);
        if (!target) {
            res.status(404).json({ error: 'Item not found' });
            return;
        }
        const duplicate = room.files.some((f) => f.id !== fileId && f.type === target.type && f.name.toLowerCase() === rawName.toLowerCase());
        if (duplicate) {
            res.status(409).json({ error: `${target.type === 'folder' ? 'Folder' : 'File'} already exists` });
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
        await room.save();
        broadcastFilesSync(roomId, room.files);
        res.json({ files: room.files });
    }
    catch (error) {
        console.error('Error renaming file/folder:', error);
        res.status(500).json({ error: 'Failed to rename item' });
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
        await Room_1.RoomModel.updateOne({ roomId: entry.roomId, "files.id": entry.fileId }, { $set: { "files.$.content": entry.content } });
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
    console.log('New client connected');
    ws.on('message', async (messageAsString) => {
        const data = JSON.parse(messageAsString.toString());
        if (data.type === 'join') {
            currentRoom = data.roomId;
            const userName = data.userName || 'User';
            const userPicture = data.userPicture || '';
            if (!rooms.has(currentRoom)) {
                rooms.set(currentRoom, new Map());
            }
            const userData = {
                id: crypto_1.default.randomUUID(),
                name: userName,
                color: getRandomColor(),
                picture: userPicture
            };
            rooms.get(currentRoom).set(ws, userData);
            console.log(`User ${userName} joined room: ${currentRoom}. Total users: ${rooms.get(currentRoom).size}`);
            broadcastRoomUsers(currentRoom);
        }
        else if (data.type === 'code_change') {
            const roomClients = rooms.get(currentRoom);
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
            const saveKey = `${currentRoom}:${data.fileId}`;
            if (pendingSaves.has(saveKey)) {
                await flushFileSave(saveKey);
            }
            else {
                try {
                    await Room_1.RoomModel.updateOne({ roomId: currentRoom, "files.id": data.fileId }, { $set: { "files.$.content": data.content } });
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
                    broadcastRoomUsers(currentRoom);
                }
            }
        }
        else if (data.type === 'typing') {
            const roomClients = rooms.get(currentRoom);
            if (roomClients) {
                const sender = roomClients.get(ws);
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
            const userData = roomClients.get(ws);
            console.log(`Client ${userData?.name} disconnected from room: ${currentRoom}`);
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
