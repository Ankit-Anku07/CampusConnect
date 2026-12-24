import express from "express";
import Project from "../models/Project.js";
import JoinRequest from "../models/JoinRequest.js";
import Conversation from "../models/Conversation.js";
import User from "../models/User.js";
import { logActivity } from "../utils/activity.js";
import { createNotification } from "../utils/notifications.js";
import { isValidObjectId } from "../utils/validation.js";
import { addMemberAtomically } from "../utils/membership.js";
import Invitation from "../models/Invitation.js";

const router = express.Router();

async function handleDecision(req, res, nextStatus) {
  if (!isValidObjectId(req.params.id)) {
    return res.status(400).json({ message: "Invalid join request id" });
  }

  const joinRequest = await JoinRequest.findById(req.params.id);
  if (!joinRequest) {
    return res.status(404).json({ message: "Join request not found" });
  }

  const project = await Project.findById(joinRequest.projectId);
  if (!project) {
    return res.status(404).json({ message: "Project not found" });
  }

  if (
    project.creatorId.toString() !== req.dbUser._id.toString() ||
    String(project.campusId) !== String(req.campus._id)
  ) {
    return res.status(403).json({ message: "Only the owner can update join requests" });
  }

  if (joinRequest.status !== "pending") {
    return res.status(400).json({ message: "This request has already been processed" });
  }

  const student = await User.findById(joinRequest.studentId);
  const studentName = student?.name || "Student";

  if (nextStatus === "accepted") {
    // BUG FIX: capacity previously ignored existingMembersCount (offline members),
    // so teams could be over-filled even though the UI showed them as full.
    const offline = project.existingMembersCount || 0;
    if (offline + project.members.length >= project.teamSize) {
      return res.status(400).json({ message: "Team is already full" });
    }

    if (project.members.map(String).includes(joinRequest.studentId.toString())) {
      return res.status(400).json({ message: "Student is already a member" });
    }

    // Atomic add (shared with invitations): only succeeds if a spot is still
    // free, so two accepts at the same moment can't push the team past teamSize.
    // It also adds the student to team chat and closes the team when full.
    const updated = await addMemberAtomically(project._id, joinRequest.studentId);
    if (!updated) {
      return res.status(409).json({ message: "Team filled up before this request could be accepted" });
    }

    joinRequest.status = "accepted";
    await joinRequest.save();

    // Accepting a request supersedes any pending invitation to the same student
    await Invitation.updateMany(
      { projectId: project._id, inviteeId: joinRequest.studentId, status: "pending" },
      { status: "accepted" }
    );

    // Log activity
    await logActivity({
      projectId: project._id,
      userId: joinRequest.studentId,
      action: "member_joined",
      details: `${studentName} joined the team`,
    });

    // Notify student
    await createNotification({
      recipientId: joinRequest.studentId,
      senderId: req.dbUser._id,
      type: "join_request_accepted",
      title: "Join Request Accepted! 🎉",
      message: `Your request to join "${project.title}" has been accepted! You can now access the project workspace and team chat.`,
      link: `/projects/${project._id}`,
      projectId: project._id,
    });

    return res.json({ joinRequest, project: updated });
  }

  joinRequest.status = "rejected";
  await joinRequest.save();

  // Notify student of rejection
  await createNotification({
    recipientId: joinRequest.studentId,
    senderId: req.dbUser._id,
    type: "join_request_rejected",
    title: "Join Request Update",
    message: `Your request to join "${project.title}" was declined. Feel free to explore other open projects!`,
    link: `/projects/${project._id}`,
    projectId: project._id,
  });

  res.json({ joinRequest });
}

// BUG FIX: handleDecision is async and had no try/catch. In Express 4 a rejected
// promise is never passed to the error handler, so any DB error left the request
// hanging and logged an unhandled rejection.
const wrap = (status) => async (req, res) => {
  try {
    await handleDecision(req, res, status);
  } catch (error) {
    console.error(`join request ${status}:`, error);
    if (!res.headersSent) res.status(500).json({ message: "Failed to update join request" });
  }
};

router.put("/:id/accept", wrap("accepted"));
router.put("/:id/reject", wrap("rejected"));

export default router;
