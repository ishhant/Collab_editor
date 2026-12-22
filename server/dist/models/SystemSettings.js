"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SystemSettingsModel = void 0;
const mongoose_1 = __importDefault(require("mongoose"));
const announcementHistorySchema = new mongoose_1.default.Schema({
    text: { type: String, required: true },
    style: { type: String, enum: ['neutral', 'green', 'amber', 'red'], default: 'neutral' },
    audience: { type: String, enum: ['all', 'free', 'admins'], default: 'all' },
    expiresAt: { type: Date, default: null },
    authorName: { type: String, default: '' },
    authorEmail: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now }
}, { _id: false });
const systemSettingsSchema = new mongoose_1.default.Schema({
    key: { type: String, required: true, unique: true, default: 'global' },
    announcementText: { type: String, default: '' },
    announcementType: { type: String, enum: ['neutral', 'green', 'amber', 'red', 'info', 'warning', 'success'], default: 'neutral' },
    announcementAudience: { type: String, enum: ['all', 'free', 'admins'], default: 'all' },
    announcementExpiresAt: { type: Date, default: null },
    announcementHistory: { type: [announcementHistorySchema], default: [] },
    pauseNewSignups: { type: Boolean, default: false },
    pauseRoomCreation: { type: Boolean, default: false },
    maintenanceMode: { type: Boolean, default: false },
    baseWorkspaceLimit: { type: Number, default: 2 },
    maxInviteBonus: { type: Number, default: 3 },
    freeImportLimitMb: { type: Number, default: 10 },
    freeTotalStorageMb: { type: Number, default: 10 },
    adminImportLimitMb: { type: Number, default: 50 },
    plusTotalStorageMb: { type: Number, default: 50 },
    quotaTierVersion: { type: Number, default: 0 },
    maxSingleFileMb: { type: Number, default: 50 },
    maxFilesPerWorkspace: { type: Number, default: 99999 }
}, { timestamps: true });
exports.SystemSettingsModel = mongoose_1.default.model('SystemSettings', systemSettingsSchema);
