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
const JWT_SECRET = process.env.JWT_SECRET || 'cosync-dev-secret-change-in-production';
const googleClient = new google_auth_library_1.OAuth2Client(GOOGLE_CLIENT_ID);
mongoose_1.default.connect(MONGODB_URI)
    .then(() => console.log('Connected to MongoDB Successfully!'))
    .catch(err => console.error('MongoDB Connection Error:', err));
const detectLanguage = (fileName) => {
    const ext = fileName.split('.').pop()?.toLowerCase() || '';
    switch (ext) {
        case 'py': return 'python';
        case 'html':
        case 'htm': return 'html';
        case 'css': return 'css';
        case 'json': return 'json';
        case 'js':
        case 'jsx':
        case 'ts':
        case 'tsx': return 'javascript';
        default: return 'text';
    }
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
            .select('roomId name files createdAt updatedAt');
        res.json({
            rooms: userRooms.map((room) => ({
                roomId: room.roomId,
                name: room.name || 'Untitled Workspace',
                fileCount: room.files.filter((f) => f.type !== 'folder').length,
                updatedAt: room.updatedAt
            }))
        });
    }
    catch (error) {
        console.error('Error listing rooms:', error);
        res.status(500).json({ error: 'Failed to fetch workspaces' });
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
                fileCount: 0,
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
                fileCount: updated.files.filter((f) => f.type !== 'folder').length,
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
        const newItem = {
            id: crypto_1.default.randomUUID(),
            name: rawName,
            type: itemType,
            language: itemType === 'folder' ? 'text' : detectLanguage(rawName),
            content: ''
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
