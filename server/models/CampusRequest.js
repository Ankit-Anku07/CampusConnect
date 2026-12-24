import mongoose from "mongoose";

/** "Bring CampusConnect to my college" lead — reviewed by the platform owner. */
const campusRequestSchema = new mongoose.Schema(
  {
    requesterId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    contactName: { type: String, required: true, trim: true, maxlength: 100 },
    contactEmail: { type: String, required: true, trim: true, lowercase: true, maxlength: 200 },
    collegeName: { type: String, required: true, trim: true, maxlength: 150 },
    emailDomain: { type: String, required: true, trim: true, lowercase: true, maxlength: 100 },
    role: { type: String, enum: ["student", "faculty", "admin", "club"], default: "student" },
    estimatedStudents: { type: Number, default: 0, min: 0 },
    message: { type: String, default: "", maxlength: 1000 },
    status: { type: String, enum: ["new", "contacted", "approved", "rejected"], default: "new", index: true },
    campusId: { type: mongoose.Schema.Types.ObjectId, ref: "Campus", default: null },
  },
  { timestamps: true }
);

export default mongoose.model("CampusRequest", campusRequestSchema);
