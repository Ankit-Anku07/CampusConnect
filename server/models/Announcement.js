import mongoose from "mongoose";

/** Campus-wide announcement posted by a campus admin (hackathons, deadlines, events). */
const announcementSchema = new mongoose.Schema(
  {
    campusId: { type: mongoose.Schema.Types.ObjectId, ref: "Campus", required: true, index: true },
    authorId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    title: { type: String, required: true, trim: true, maxlength: 150 },
    body: { type: String, required: true, maxlength: 3000 },
    type: { type: String, enum: ["info", "event", "deadline", "urgent"], default: "info" },
    link: { type: String, default: "" },
    pinned: { type: Boolean, default: false },
    expiresAt: { type: Date, default: null },
  },
  { timestamps: true }
);

export default mongoose.model("Announcement", announcementSchema);
