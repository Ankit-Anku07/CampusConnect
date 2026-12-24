import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    clerkId: { type: String, required: true, unique: true },
    // Tenant: the college this user belongs to (assigned from the email domain)
    campusId: { type: mongoose.Schema.Types.ObjectId, ref: "Campus", default: null, index: true },
    role: { type: String, enum: ["student", "campus_admin"], default: "student" },
    isSuspended: { type: Boolean, default: false },
    suspendedReason: { type: String, default: "" },
    // How much time the student can commit — the #1 cause of team friction
    availability: {
      hoursPerWeek: { type: Number, default: 0, min: 0, max: 60 },
      preferredTime: {
        type: String,
        enum: ["", "mornings", "afternoons", "evenings", "weekends", "flexible"],
        default: "",
      },
    },
    openToInvites: { type: Boolean, default: true },
    // Email notification preferences (each email carries a one-click unsubscribe link)
    emailPrefs: {
      digest: { type: Boolean, default: true },
      reminders: { type: Boolean, default: true },
      mentions: { type: Boolean, default: true },
    },
    // Random token for unsubscribe links (no login needed to opt out)
    emailToken: { type: String, default: null, index: true, sparse: true },
    lastDigestAt: { type: Date, default: null },
    lastActiveAt: { type: Date, default: null },
    name: { type: String, default: "" },
    email: { type: String, default: "" },
    college: { type: String, default: "" },
    branch: { type: String, default: "" },
    year: { type: String, default: "" },
    bio: { type: String, default: "" },
    skills: { type: [String], default: [] },
    interests: { type: [String], default: [] },
    github: { type: String, default: "" },
    linkedin: { type: String, default: "" },
    experienceLevel: {
      type: String,
      enum: ["Beginner", "Intermediate", "Advanced"],
      default: "Intermediate",
    },
    preferredCategories: { type: [String], default: [] },
    learningGoals: { type: [String], default: [] },
  },
  { timestamps: true }
);

export default mongoose.model("User", userSchema);
