import mongoose from 'mongoose';

const fileSchema = new mongoose.Schema({
  id: { type: String, required: true },
  name: { type: String, required: true },
  type: { type: String, enum: ['file', 'folder'], default: 'file' },
  language: { type: String, default: 'javascript' },
  content: { type: String, default: '' }
});

const roomSchema = new mongoose.Schema({
  roomId: { type: String, required: true, unique: true },
  name: { type: String, default: 'Untitled Workspace' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  githubRepo: { type: String, default: '' },
  githubBranch: { type: String, default: '' },
  files: [fileSchema]
}, { timestamps: true });

export const RoomModel = mongoose.model('Room', roomSchema);
