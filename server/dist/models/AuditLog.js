"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuditLogModel = void 0;
const mongoose_1 = __importDefault(require("mongoose"));
const auditLogSchema = new mongoose_1.default.Schema({
    actorId: { type: mongoose_1.default.Schema.Types.ObjectId, ref: 'User', required: true },
    actorName: { type: String, required: true },
    actorEmail: { type: String, required: true },
    action: { type: String, required: true },
    targetType: { type: String, enum: ['user', 'workspace', 'system'], required: true },
    targetId: { type: String, default: '' },
    targetLabel: { type: String, default: '' },
    details: { type: String, default: '' }
}, { timestamps: true });
auditLogSchema.index({ createdAt: -1 });
exports.AuditLogModel = mongoose_1.default.model('AuditLog', auditLogSchema);
