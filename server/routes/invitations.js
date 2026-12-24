import express from "express";
import Invitation from "../models/Invitation.js";
import Project from "../models/Project.js";
import JoinRequest from "../models/JoinRequest.js";
import { addMemberAtomically } from "../utils/membership.js";
import { logActivity } from "../utils/activity.js";
import { createNotification } from "../utils/notifications.js";
import { isValidObjectId } from "../utils/validation.js";

const router = express.Router();

router.param("id", (req, res, next, value) => {
  if (!isValidObjectId(value)) return res.status(400).json({ message: "Invalid invitation id" });
  next();
});

// ── GET /api/invitations — my pending invitations ──────────────────────────
router.get("/", async (req, res) => {
  try {
    const invitations = await Invitation.find({ inviteeId: req.dbUser._id, status: "pending" })
      .populate("projectId", "title description category requiredSkills teamSize members existingMembersCount deadline isOpen")
      .populate("inviterId", "name college branch")
      .sort({ createdAt: -1 })
      .lean();
    res.json({ invitations: invitations.filter((i) => i.projectId) });
  } catch (error) {
    console.error("GET /invitations error:", error);
    res.status(500).json({ message: "Failed to load invitations" });
  }
});

async function loadOwnInvitation(req, res) {
  const invitation = await Invitation.findById(req.params.id);
  if (!invitation || invitation.inviteeId.toString() !== req.dbUser._id.toString()) {
    res.status(404).json({ message: "Invitation not found" });
    return null;
  }
  if (invitation.status !== "pending") {
    res.status(400).json({ message: `This invitation was already ${invitation.status}` });
    return null;
  }
  return invitation;
}

// ── PUT /api/invitations/:id/accept ────────────────────────────────────────
router.put("/:id/accept", async (req, res) => {
  try {
    const invitation = await loadOwnInvitation(req, res);
    if (!invitation) return;

    const project = await Project.findById(invitation.projectId);
    if (!project || project.deadline < new Date()) {
      invitation.status = "cancelled";
      await invitation.save();
      return res.status(400).json({ message: "This project is no longer active" });
    }

    const updated = await addMemberAtomically(project._id, req.dbUser._id);
    if (!updated) {
      invitation.status = "cancelled";
      await invitation.save();
      return res.status(409).json({ message: "Sorry — this team filled up before you accepted" });
    }

    invitation.status = "accepted";
    await invitation.save();

    // Keep any join request the student had in sync
    await JoinRequest.updateOne(
      { projectId: project._id, studentId: req.dbUser._id },
      { status: "accepted" }
    );

    await logActivity({
      projectId: project._id,
      userId: req.dbUser._id,
      action: "member_joined",
      details: `${req.dbUser.name} joined via invitation`,
    });
    await createNotification({
      recipientId: invitation.inviterId,
      senderId: req.dbUser._id,
      type: "invitation_accepted",
      title: "Invitation accepted 🎉",
      message: `${req.dbUser.name} accepted your invitation to "${project.title}"`,
      link: `/projects/${project._id}`,
      projectId: project._id,
    });

    res.json({ invitation, project: updated });
  } catch (error) {
    console.error("PUT /invitations/:id/accept error:", error);
    res.status(500).json({ message: "Failed to accept invitation" });
  }
});

// ── PUT /api/invitations/:id/decline ───────────────────────────────────────
router.put("/:id/decline", async (req, res) => {
  try {
    const invitation = await loadOwnInvitation(req, res);
    if (!invitation) return;
    invitation.status = "declined";
    await invitation.save();

    const project = await Project.findById(invitation.projectId).select("title").lean();
    await createNotification({
      recipientId: invitation.inviterId,
      senderId: req.dbUser._id,
      type: "invitation_declined",
      title: "Invitation declined",
      message: `${req.dbUser.name} declined your invitation to "${project?.title || "your project"}"`,
      link: `/projects/${invitation.projectId}`,
      projectId: invitation.projectId,
    });
    res.json({ invitation });
  } catch (error) {
    console.error("PUT /invitations/:id/decline error:", error);
    res.status(500).json({ message: "Failed to decline invitation" });
  }
});

export default router;
