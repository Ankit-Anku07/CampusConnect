import mongoose from "mongoose";

/** A moderation report filed by a student, handled by that campus's admins. */
const reportSchema = new mongoose.Schema(
  {
    campusId: { type: mongoose.Schema.Types.ObjectId, ref: "Campus", required: true, index: true },
    reporterId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    targetType: { type: String, enum: ["user", "project", "message"], required: true },
    targetId: { type: mongoose.Schema.Types.ObjectId, required: true },
    reason: {
      type: String,
      enum: ["spam", "harassment", "inappropriate", "plagiarism", "fake", "other"],
      required: true,
    },
    details: { type: String, default: "", maxlength: 1000 },
    status: { type: String, enum: ["open", "resolved", "dismissed"], default: "open", index: true },
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    resolutionNote: { type: String, default: "", maxlength: 1000 },
    resolvedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

// One open report per reporter per target (prevents report spam)
reportSchema.index(
  { reporterId: 1, targetType: 1, targetId: 1 },
  { unique: true, partialFilterExpression: { status: "open" } }
);

export default mongoose.model("Report", reportSchema);
