import Project from "../models/Project.js";
import JoinRequest from "../models/JoinRequest.js";
import Invitation from "../models/Invitation.js";
import Conversation from "../models/Conversation.js";
import { getIO } from "../socket.js";

export function filledSpots(project) {
  return (project.existingMembersCount || 0) + (project.members?.length || 0);
}

/**
 * Atomically add a member only if a spot is still free. Returns the updated
 * project, or null when the team filled up / the user is already a member.
 */
export async function addMemberAtomically(projectId, userId) {
  const updated = await Project.findOneAndUpdate(
    {
      _id: projectId,
      members: { $ne: userId },
      $expr: {
        $lt: [{ $add: [{ $size: "$members" }, { $ifNull: ["$existingMembersCount", 0] }] }, "$teamSize"],
      },
    },
    { $push: { members: userId } },
    { new: true }
  );
  if (!updated) return null;

  await Conversation.findOneAndUpdate(
    { type: "project", projectId },
    { $addToSet: { participants: userId } }
  );

  // Close the team and clear outstanding requests/invites once it's full
  if (filledSpots(updated) >= updated.teamSize) {
    updated.isOpen = false;
    await updated.save();
    await Promise.all([
      JoinRequest.updateMany(
        { projectId, status: "pending", studentId: { $ne: userId } },
        { status: "rejected" }
      ),
      Invitation.updateMany(
        { projectId, status: "pending", inviteeId: { $ne: userId } },
        { status: "cancelled" }
      ),
    ]);
  }

  return updated;
}

/**
 * Removed/leaving members must stop receiving live events for the project.
 * Rooms are server-side, so pull every socket of that user out of them.
 */
export async function evictFromProjectRooms(projectId, userId) {
  const io = getIO();
  if (!io) return;
  const rooms = [`project_${projectId}`];
  const conv = await Conversation.findOne({ type: "project", projectId }).select("_id").lean();
  if (conv) rooms.push(`conv_${conv._id}`);
  io.in(`user_${userId}`).socketsLeave(rooms);
}
