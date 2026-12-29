import mongoose from 'mongoose';

const interviewActivitySchema = new mongoose.Schema({
  id: { type: String, required: true },
  eventType: { type: String, required: true },
  message: { type: String, required: true },
  actorName: { type: String, default: '' },
  timestamp: { type: Date, default: Date.now }
}, { _id: false });

const interviewEvaluationSchema = new mongoose.Schema({
  roomId: { type: String, required: true, unique: true },
  interviewerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  notes: { type: String, default: '' },
  ratings: {
    problemSolving: { type: Number, min: 0, max: 5, default: 0 },
    codeQuality: { type: Number, min: 0, max: 5, default: 0 },
    communication: { type: Number, min: 0, max: 5, default: 0 }
  },
  recommendation: {
    type: String,
    enum: ['strong_yes', 'yes', 'neutral', 'no', 'strong_no', ''],
    default: ''
  },
  activityLog: { type: [interviewActivitySchema], default: [] }
}, { timestamps: true });

export const InterviewEvaluationModel = mongoose.model('InterviewEvaluation', interviewEvaluationSchema);
