import express from "express";
import Announcement from "../models/Announcement.js";
import CampusRequest from "../models/CampusRequest.js";
import { publicCampus, isValidDomain, normalizeDomain, emailDomain } from "../services/campus.js";
import { cleanString } from "../utils/validation.js";

const router = express.Router();

// ── GET /api/campus/current — who am I, which campus, what can I do ────────
router.get("/current", (req, res) => {
  res.json({
    campus: publicCampus(req.campus),
    role: req.dbUser.role,
    isCampusAdmin: Boolean(req.campus) && (req.dbUser.role === "campus_admin" || req.isSuperAdmin),
    isSuperAdmin: req.isSuperAdmin,
    // Onboarding hint for the client when the user has no campus yet
    status: req.campus ? "ok" : req.campusAssignment === "SEAT_LIMIT" ? "SEAT_LIMIT" : "NO_CAMPUS",
    emailDomain: emailDomain(req.dbUser.email),
  });
});

// ── GET /api/campus/announcements ──────────────────────────────────────────
router.get("/announcements", async (req, res) => {
  try {
    if (!req.campus) return res.json({ announcements: [] });
    const now = new Date();
    const announcements = await Announcement.find({
      campusId: req.campus._id,
      $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
    })
      .populate("authorId", "name")
      .sort({ pinned: -1, createdAt: -1 })
      .limit(20)
      .lean();
    res.json({ announcements });
  } catch (error) {
    console.error("GET /campus/announcements error:", error);
    res.status(500).json({ message: "Failed to load announcements" });
  }
});

// ── POST /api/campus/requests — "bring CampusConnect to my college" ────────
router.post("/requests", async (req, res) => {
  try {
    const collegeName = cleanString(req.body.collegeName, 150);
    const domain = normalizeDomain(req.body.emailDomain || emailDomain(req.dbUser.email));
    const role = ["student", "faculty", "admin", "club"].includes(req.body.role) ? req.body.role : "student";

    if (!collegeName) return res.status(400).json({ message: "College name is required" });
    if (!isValidDomain(domain)) return res.status(400).json({ message: "Enter a valid college email domain" });

    const existing = await CampusRequest.findOne({ requesterId: req.dbUser._id, status: { $in: ["new", "contacted"] } });
    if (existing) {
      return res.status(409).json({ message: "You already have a pending request", request: existing });
    }

    const request = await CampusRequest.create({
      requesterId: req.dbUser._id,
      contactName: req.dbUser.name || "Student",
      contactEmail: req.dbUser.email || "unknown@unknown.invalid",
      collegeName,
      emailDomain: domain,
      role,
      estimatedStudents: Math.max(0, parseInt(req.body.estimatedStudents, 10) || 0),
      message: cleanString(req.body.message, 1000),
    });
    res.status(201).json({ request });
  } catch (error) {
    console.error("POST /campus/requests error:", error);
    res.status(500).json({ message: "Failed to submit request" });
  }
});

export default router;
