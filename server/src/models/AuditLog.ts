import mongoose from 'mongoose';

const auditLogSchema = new mongoose.Schema({
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  actorName: { type: String, required: true },
  actorEmail: { type: String, required: true },
  action: { type: String, required: true },
  targetType: { type: String, enum: ['user', 'workspace', 'system'], required: true },
  targetId: { type: String, default: '' },
  targetLabel: { type: String, default: '' },
  details: { type: String, default: '' }
}, { timestamps: true });

auditLogSchema.index({ createdAt: -1 });

export const AuditLogModel = mongoose.model('AuditLog', auditLogSchema);
