import express from "express";
import CampusRequest from "../models/CampusRequest.js";
import Project from "../models/Project.js";
import Task from "../models/Task.js";
import Milestone from "../models/Milestone.js";
import { isValidDomain, normalizeDomain } from "../services/campus.js";
import { cleanString, isValidObjectId } from "../utils/validation.js";
import User from "../models/User.js";

const router = express.Router();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// ── POST /api/public/campus-requests — sales/demo lead from the landing page ─
router.post("/campus-requests", async (req, res) => {
  try {
    const contactName = cleanString(req.body.contactName, 100);
    const contactEmail = cleanString(req.body.contactEmail, 200).toLowerCase();
    const collegeName = cleanString(req.body.collegeName, 150);
    const domain = normalizeDomain(req.body.emailDomain);
    const role = ["student", "faculty", "admin", "club"].includes(req.body.role) ? req.body.role : "admin";

    // Honeypot field: bots fill every input, humans never see this one
    if (req.body.website) return res.status(201).json({ ok: true });

    if (!contactName || !collegeName) {
      return res.status(400).json({ message: "Name and college are required" });
    }
    if (!EMAIL_RE.test(contactEmail)) return res.status(400).json({ message: "Enter a valid email" });
    if (!isValidDomain(domain)) return res.status(400).json({ message: "Enter a valid college email domain" });

    await CampusRequest.create({
      contactName,
      contactEmail,
      collegeName,
      emailDomain: domain,
      role,
      estimatedStudents: Math.min(1_000_000, Math.max(0, parseInt(req.body.estimatedStudents, 10) || 0)),
      message: cleanString(req.body.message, 1000),
    });
    res.status(201).json({ ok: true });
  } catch (error) {
    console.error("POST /public/campus-requests error:", error);
    res.status(500).json({ message: "Failed to submit request" });
  }
});

// ── GET /api/public/showcase/:id — public portfolio page for a project ─────
router.get("/showcase/:id", async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) return res.status(404).json({ message: "Not found" });

    const project = await Project.findOne({ _id: req.params.id, "showcase.isPublic": true })
      .select("title description category requiredSkills status startDate deadline showcase members creatorId campusId createdAt")
      .populate("members", "name branch year skills github linkedin")
      .populate("creatorId", "name")
      .populate("campusId", "name branding")
      .lean();
    if (!project) return res.status(404).json({ message: "Showcase not found" });

    const [taskStats, milestones] = await Promise.all([
      Task.aggregate([
        { $match: { projectId: project._id } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
      Milestone.find({ projectId: project._id }).select("title status dueDate completedAt").sort({ dueDate: 1 }).lean(),
    ]);
    const total = taskStats.reduce((s, t) => s + t.count, 0);
    const completed = taskStats.find((t) => t._id === "completed")?.count || 0;

    res.json({
      project: {
        ...project,
        campus: project.campusId ? { name: project.campusId.name, branding: project.campusId.branding } : null,
        campusId: undefined,
      },
      stats: { totalTasks: total, completedTasks: completed },
      milestones,
    });
  } catch (error) {
    console.error("GET /public/showcase error:", error);
    res.status(500).json({ message: "Failed to load showcase" });
  }
});

// ── One-click unsubscribe (linked from every email; no sign-in needed) ─────
const PREF_TYPES = ["digest", "reminders", "mentions"];
const TOKEN_RE = /^[a-f0-9]{48}$/;

router.get("/email-preferences", async (req, res) => {
  const token = String(req.query.token || "");
  if (!TOKEN_RE.test(token)) return res.status(404).json({ message: "Invalid link" });
  const user = await User.findOne({ emailToken: token }).select("emailPrefs name").lean();
  if (!user) return res.status(404).json({ message: "Invalid link" });
  res.json({ name: (user.name || "").split(" ")[0], emailPrefs: user.emailPrefs });
});

async function unsubscribe(req, res) {
  try {
    const token = String(req.body?.token || req.query.token || "");
    const type = String(req.body?.type || req.query.type || "all");
    if (!TOKEN_RE.test(token)) return res.status(404).json({ message: "Invalid link" });
    if (type !== "all" && !PREF_TYPES.includes(type)) return res.status(400).json({ message: "Invalid type" });

    const set = type === "all"
      ? Object.fromEntries(PREF_TYPES.map((t) => [`emailPrefs.${t}`, false]))
      : { [`emailPrefs.${type}`]: false };
    const user = await User.findOneAndUpdate({ emailToken: token }, { $set: set }, { new: true }).select("emailPrefs").lean();
    if (!user) return res.status(404).json({ message: "Invalid link" });
    res.json({ ok: true, emailPrefs: user.emailPrefs });
  } catch (error) {
    console.error("unsubscribe error:", error);
    res.status(500).json({ message: "Failed to update preferences" });
  }
}
// POST is used by the page and by mail clients' "List-Unsubscribe-Post" one-click
router.post("/unsubscribe", unsubscribe);

export default router;
