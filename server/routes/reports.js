import express from "express";
import Report from "../models/Report.js";
import User from "../models/User.js";
import Project from "../models/Project.js";
import Message from "../models/Message.js";
import Conversation from "../models/Conversation.js";
import { cleanString, isValidObjectId } from "../utils/validation.js";

const router = express.Router();
const REASONS = ["spam", "harassment", "inappropriate", "plagiarism", "fake", "other"];

/** The reported thing must exist and belong to the reporter's campus. */
async function targetInCampus(req, targetType, targetId) {
  const campusId = req.campus._id.toString();
  if (targetType === "user") {
    const user = await User.findById(targetId).select("campusId").lean();
    return user?.campusId?.toString() === campusId;
  }
  if (targetType === "project") {
    const project = await Project.findById(targetId).select("campusId").lean();
    return project?.campusId?.toString() === campusId;
  }
  // message: reporter must be able to see it
  const message = await Message.findById(targetId).select("conversationId").lean();
  if (!message) return false;
  const conv = await Conversation.findById(message.conversationId).select("type projectId participants").lean();
  if (!conv) return false;
  const me = req.dbUser._id.toString();
  if (conv.participants?.some((p) => p.toString() === me)) return true;
  if (conv.type === "project") {
    const project = await Project.findById(conv.projectId).select("members").lean();
    return Boolean(project?.members?.some((m) => m.toString() === me));
  }
  return false;
}

// ── POST /api/reports ──────────────────────────────────────────────────────
router.post("/", async (req, res) => {
  try {
    const { targetType, targetId, reason } = req.body;
    if (!["user", "project", "message"].includes(targetType)) {
      return res.status(400).json({ message: "Invalid report target type" });
    }
    if (!isValidObjectId(targetId)) return res.status(400).json({ message: "Invalid report target" });
    if (!REASONS.includes(reason)) return res.status(400).json({ message: "Please choose a reason" });
    if (targetType === "user" && targetId === req.dbUser._id.toString()) {
      return res.status(400).json({ message: "You can't report yourself" });
    }

    if (!(await targetInCampus(req, targetType, targetId))) {
      return res.status(404).json({ message: "Reported item not found" });
    }

    try {
      const report = await Report.create({
        campusId: req.campus._id,
        reporterId: req.dbUser._id,
        targetType,
        targetId,
        reason,
        details: cleanString(req.body.details, 1000),
      });
      res.status(201).json({ report, message: "Thanks — your campus admins will review this." });
    } catch (err) {
      if (err.code === 11000) {
        return res.status(409).json({ message: "You've already reported this. Admins are reviewing it." });
      }
      throw err;
    }
  } catch (error) {
    console.error("POST /reports error:", error);
    res.status(500).json({ message: "Failed to submit report" });
  }
});

export default router;
