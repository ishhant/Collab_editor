"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.UserModel = void 0;
const mongoose_1 = __importDefault(require("mongoose"));
const userSchema = new mongoose_1.default.Schema({
    googleId: { type: String, unique: true, sparse: true },
    githubId: { type: String, unique: true, sparse: true },
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true },
    picture: { type: String, default: '' },
    githubUsername: { type: String, default: '' },
    githubAccessToken: { type: String, default: '' },
    role: { type: String, enum: ['user', 'admin'], default: 'user' },
    plan: { type: String, enum: ['free', 'plus'], default: 'free' },
    isSuspended: { type: Boolean, default: false },
    suspensionReason: { type: String, default: '' },
    extraWorkspaceSlots: { type: Number, default: 0 },
    lastActiveAt: { type: Date, default: Date.now },
    referralCode: { type: String, unique: true, sparse: true },
    referredBy: { type: mongoose_1.default.Schema.Types.ObjectId, ref: 'User', default: null },
    referralBonusWorkspaces: { type: Number, default: 0 },
    hasCompletedTour: { type: Boolean, default: false }
}, { timestamps: true });
exports.UserModel = mongoose_1.default.model('User', userSchema);
