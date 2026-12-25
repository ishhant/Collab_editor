import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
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
  referredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  referralBonusWorkspaces: { type: Number, default: 0 },
  hasCompletedTour: { type: Boolean, default: false }
}, { timestamps: true });

export const UserModel = mongoose.model('User', userSchema);
