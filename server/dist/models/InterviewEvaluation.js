"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.InterviewEvaluationModel = void 0;
const mongoose_1 = __importDefault(require("mongoose"));
const interviewActivitySchema = new mongoose_1.default.Schema({
    id: { type: String, required: true },
    eventType: { type: String, required: true },
    message: { type: String, required: true },
    actorName: { type: String, default: '' },
    timestamp: { type: Date, default: Date.now }
}, { _id: false });
const interviewEvaluationSchema = new mongoose_1.default.Schema({
    roomId: { type: String, required: true, unique: true },
    interviewerId: { type: mongoose_1.default.Schema.Types.ObjectId, ref: 'User', required: true },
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
exports.InterviewEvaluationModel = mongoose_1.default.model('InterviewEvaluation', interviewEvaluationSchema);
