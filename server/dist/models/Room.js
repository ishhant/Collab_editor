"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.RoomModel = void 0;
const mongoose_1 = __importDefault(require("mongoose"));
const fileSchema = new mongoose_1.default.Schema({
    id: { type: String, required: true },
    name: { type: String, required: true },
    type: { type: String, enum: ['file', 'folder'], default: 'file' },
    language: { type: String, default: 'javascript' },
    content: { type: String, default: '' }
});
const roomSchema = new mongoose_1.default.Schema({
    roomId: { type: String, required: true, unique: true },
    shareCode: { type: String, unique: true, sparse: true },
    name: { type: String, default: 'Untitled Workspace' },
    mode: { type: String, enum: ['workspace', 'interview'], default: 'workspace' },
    createdBy: { type: mongoose_1.default.Schema.Types.ObjectId, ref: 'User' },
    githubRepo: { type: String, default: '' },
    githubBranch: { type: String, default: '' },
    githubBaseCommitSha: { type: String, default: '' },
    shareVisibility: { type: String, enum: ['signed-in', 'invited'], default: 'invited' },
    shareRole: { type: String, enum: ['editor', 'viewer'], default: 'viewer' },
    invitedEmails: { type: [String], default: [] },
    isPinned: { type: Boolean, default: false },
    isArchived: { type: Boolean, default: false },
    isSample: { type: Boolean, default: false },
    lastOpenedByName: { type: String, default: '' },
    lastOpenedAt: { type: Date },
    lastEditedAt: { type: Date, default: Date.now },
    interview: {
        status: { type: String, enum: ['waiting', 'live', 'paused', 'ended'], default: 'waiting' },
        durationMinutes: { type: Number, default: 45 },
        remainingSeconds: { type: Number, default: 2700 },
        lastResumedAt: { type: Date, default: null },
        endedAt: { type: Date, default: null },
        requireLobby: { type: Boolean, default: true },
        allowGuestJoin: { type: Boolean, default: true },
        admittedUserIds: { type: [String], default: [] },
        promptMarkdown: { type: String, default: '' },
        candidateName: { type: String, default: '' },
        templateKind: { type: String, default: 'js-dsa' }
    },
    files: [fileSchema]
}, { timestamps: true });
exports.RoomModel = mongoose_1.default.model('Room', roomSchema);
