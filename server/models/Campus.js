import mongoose from "mongoose";

const HEX = /^#[0-9a-fA-F]{6}$/;

/**
 * A Campus is a tenant: one college/university that has its own members,
 * projects, admins, branding and moderation queue. Students are placed into
 * a campus automatically by their verified email domain.
 */
const campusSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 150 },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    },
    // e.g. ["iitd.ac.in", "students.iitd.ac.in"] — sign-ups from these domains join this campus
    emailDomains: { type: [String], default: [], index: true },
    // When true, any signed-in user without a domain match may join (single-campus installs / demos)
    openEnrollment: { type: Boolean, default: false },
    branding: {
      primaryColor: { type: String, default: "#4f46e5", match: HEX },
      logoUrl: { type: String, default: "" },
      tagline: { type: String, default: "", maxlength: 120 },
    },
    settings: {
      // Admin must approve new projects before they're visible in Browse
      requireProjectApproval: { type: Boolean, default: false },
      maxTeamSize: { type: Number, default: 12, min: 2, max: 50 },
    },
    // Emails that become campus admins automatically when they first sign in
    pendingAdminEmails: { type: [String], default: [] },
    plan: { type: String, enum: ["trial", "standard", "premium"], default: "trial" },
    seatLimit: { type: Number, default: 0 }, // 0 = unlimited
    status: { type: String, enum: ["active", "suspended"], default: "active" },
  },
  { timestamps: true }
);


export default mongoose.model("Campus", campusSchema);
