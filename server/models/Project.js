import mongoose from "mongoose";

const projectSchema = new mongoose.Schema(
  {
    campusId: { type: mongoose.Schema.Types.ObjectId, ref: "Campus", default: null, index: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, required: true },
    category: { type: String, required: true },
    requiredSkills: { type: [String], default: [] },
    whatsappNumber: { type: String, default: "", trim: true },
    creatorId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    members: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    teamSize: { type: Number, required: true, min: 2 },
    existingMembersCount: { type: Number, default: 0, min: 0 },
    isOpen: { type: Boolean, default: true },
    status: {
      type: String,
      enum: ["planning", "active", "completed", "paused"],
      default: "active",
    },
    startDate: { type: Date, default: Date.now },
    // Moderation: campuses can require admin approval before a project is listed
    approvalStatus: {
      type: String,
      enum: ["approved", "pending", "rejected"],
      default: "approved",
      index: true,
    },
    featured: { type: Boolean, default: false },
    // Public showcase page (portfolio) for completed projects
    showcase: {
      isPublic: { type: Boolean, default: false },
      repoUrl: { type: String, default: "" },
      demoUrl: { type: String, default: "" },
      summary: { type: String, default: "", maxlength: 2000 },
    },
    deadline: { type: Date, required: true },
  },
  { timestamps: true }
);

export default mongoose.model("Project", projectSchema);
