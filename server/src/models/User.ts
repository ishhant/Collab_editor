import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
  googleId: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  picture: { type: String, default: '' },
  githubUsername: { type: String, default: '' },
  githubAccessToken: { type: String, default: '' },
  referralCode: { type: String, unique: true, sparse: true },
  referredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  referralBonusWorkspaces: { type: Number, default: 0 },
  hasCompletedTour: { type: Boolean, default: false }
}, { timestamps: true });

export const UserModel = mongoose.model('User', userSchema);
