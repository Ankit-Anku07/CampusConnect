import express from "express";
import { PREDEFINED_SKILLS, PROJECT_CATEGORIES } from "../constants/skills.js";
import Project from "../models/Project.js";
import JoinRequest from "../models/JoinRequest.js";
import Task from "../models/Task.js";
import Milestone from "../models/Milestone.js";
import Resource from "../models/Resource.js";
import Activity from "../models/Activity.js";
import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";
import User from "../models/User.js";
import Meeting from "../models/Meeting.js";
import { logActivity } from "../utils/activity.js";
import { createNotification } from "../utils/notifications.js";
import { escapeRegex, isValidObjectId, isSafeHttpUrl, cleanString } from "../utils/validation.js";
import Invitation from "../models/Invitation.js";
import { inMyCampus, isCampusAdmin } from "../middleware/tenant.js";
import { evictFromProjectRooms, filledSpots } from "../utils/membership.js";

const router = express.Router();

/**
 * Every /:id route goes through here: malformed ids -> 400, and projects from
 * another campus -> 404 (tenant isolation — they simply don't exist for you).
 */
router.param("id", async (req, res, next, id) => {
  if (!isValidObjectId(id)) {
    return res.status(400).json({ message: "Invalid project id" });
  }
  try {
    const meta = await Project.findById(id).select("campusId approvalStatus creatorId members").lean();
    if (!meta || (!inMyCampus(req, meta) && !req.isSuperAdmin)) {
      return res.status(404).json({ message: "Project not found" });
    }
    req.projectMeta = meta;
    next();
  } catch (error) {
    next(error);
  }
});

/** Pending/rejected projects are only visible to their team and campus admins. */
function canSeeUnapproved(req, meta) {
  if (meta.approvalStatus === "approved") return true;
  const me = req.dbUser._id.toString();
  return isCampusAdmin(req) || meta.members.some((m) => m.toString() === me);
}

function stripEmail(user) {
  if (user && typeof user === "object") delete user.email;
  return user;
}

// Public browse listing condition shared by list + recommendations
const listedFilter = (req) => ({
  campusId: req.campus._id,
  approvalStatus: "approved",
  isOpen: true,
  deadline: { $gte: new Date() },
});

// ── GET /api/projects/recommendations (Skill & interest matching) ───────────
router.get("/recommendations", async (req, res) => {
  try {
    const user = req.dbUser;
    const userSkills = Array.isArray(user.skills) ? user.skills : [];
    const userInterests = Array.isArray(user.interests) ? user.interests : [];
    const preferredCategories = Array.isArray(user.preferredCategories) ? user.preferredCategories : [];

    // Find open projects where user is not creator and not a member
    const filter = {
      ...listedFilter(req),
      creatorId: { $ne: user._id },
      members: { $ne: user._id },
    };

    // Pre-filter in the DB so we don't load every open project into memory
    const prefilter = userSkills.length
      ? { ...filter, $or: [{ requiredSkills: { $in: userSkills } }, { requiredSkills: { $size: 0 } }, { category: { $in: preferredCategories } }] }
      : filter;
    const projects = await Project.find(prefilter)
      .populate("creatorId", "name college")
      .populate("members", "name")
      .sort({ featured: -1, createdAt: -1 })
      .limit(200)
      .lean();

    // Check existing join requests by this user to avoid recommending already applied
    const appliedRequests = await JoinRequest.find({
      studentId: user._id,
      status: { $in: ["pending", "accepted"] },
    }).select("projectId").lean();
    const appliedProjectIds = new Set(appliedRequests.map((r) => r.projectId.toString()));

    const recommendations = [];

    for (const proj of projects) {
      if (appliedProjectIds.has(proj._id.toString())) continue;

      const reqSkills = Array.isArray(proj.requiredSkills) ? proj.requiredSkills : [];
      const totalRequired = reqSkills.length;

      // 1. Skill overlap calculation
      let matchedSkills = [];
      let missingSkills = [];
      let skillScore = 50; // Default if project has no skill restrictions

      if (totalRequired > 0) {
        matchedSkills = reqSkills.filter((s) => userSkills.includes(s));
        missingSkills = reqSkills.filter((s) => !userSkills.includes(s));
        skillScore = Math.round((matchedSkills.length / totalRequired) * 100);
      } else {
        matchedSkills = [...userSkills];
      }

      // 2. Category & interest overlap
      let categoryMatch = false;
      if (
        preferredCategories.includes(proj.category) ||
        userInterests.some((i) => i.toLowerCase().includes(proj.category.toLowerCase()))
      ) {
        categoryMatch = true;
      }
      const categoryScore = categoryMatch ? 100 : 0;

      // 3. Team capacity score (preference for projects with open spots)
      const filled = (proj.existingMembersCount || 0) + proj.members.length;
      const spotsLeft = Math.max(0, proj.teamSize - filled);
      if (spotsLeft <= 0) continue; // Skip full projects

      // 4. Deterministic weighted score: 70% skills + 30% category/interests
      const matchScore = Math.min(
        100,
        Math.round(skillScore * 0.7 + categoryScore * 0.3)
      );

      // Generate explainable reason
      let reason = "";
      if (matchedSkills.length > 0) {
        reason = `Matches ${matchedSkills.length} required skill${
          matchedSkills.length > 1 ? "s" : ""
        } (${matchedSkills.slice(0, 3).join(", ")})${
          categoryMatch ? " and matches your preferred category." : "."
        }`;
      } else if (categoryMatch) {
        reason = `Aligns with your interest in ${proj.category}.`;
      } else {
        reason = "Open project seeking student collaborators.";
      }

      recommendations.push({
        project: proj,
        matchScore,
        matchedSkills,
        missingSkills,
        categoryMatch,
        spotsLeft,
        reason,
      });
    }

    // Sort descending by matchScore
    recommendations.sort((a, b) => b.matchScore - a.matchScore);

    res.json({ recommendations: recommendations.slice(0, 15) });
  } catch (error) {
    console.error("GET /projects/recommendations error:", error);
    res.status(500).json({ message: "Failed to generate recommendations" });
  }
});

// ── Create project ─────────────────────────────────────────────────────────
router.post("/", async (req, res) => {
  try {
    const {
      title,
      description,
      category,
      requiredSkills,
      teamSize,
      existingMembersCount,
      deadline,
      whatsappNumber,
    } = req.body;

    if (
      typeof title !== "string" || !title.trim() ||
      typeof description !== "string" || !description.trim() ||
      !category || !teamSize || !deadline
    ) {
      return res.status(400).json({ message: "Missing required fields" });
    }

    if (!PROJECT_CATEGORIES.includes(category)) {
      return res.status(400).json({ message: "Invalid category" });
    }

    const skills = Array.isArray(requiredSkills) ? requiredSkills : [];
    if (skills.some((s) => !PREDEFINED_SKILLS.includes(s))) {
      return res.status(400).json({ message: "Invalid required skills" });
    }

    const size = Number(teamSize);
    if (!Number.isInteger(size) || size < 2) {
      return res.status(400).json({ message: "Team size must be an integer of at least 2" });
    }
    const maxTeam = req.campus.settings?.maxTeamSize || 12;
    if (size > maxTeam) {
      return res.status(400).json({ message: `Your campus allows teams of up to ${maxTeam}` });
    }

    const existing = Math.max(0, parseInt(existingMembersCount, 10) || 0);
    if (existing >= size) {
      return res.status(400).json({ message: "Existing member count must be less than team size" });
    }

    const deadlineDate = new Date(deadline);
    if (isNaN(deadlineDate.getTime()) || deadlineDate <= new Date()) {
      return res.status(400).json({ message: "Deadline must be a valid future date" });
    }

    if (whatsappNumber && !/^[+\d\s\-().]{7,20}$/.test(String(whatsappNumber).trim())) {
      return res.status(400).json({ message: "Invalid WhatsApp number format" });
    }

    const totalFilled = existing + 1;

    const needsApproval = Boolean(req.campus.settings?.requireProjectApproval) && !isCampusAdmin(req);

    const project = await Project.create({
      campusId: req.campus._id,
      approvalStatus: needsApproval ? "pending" : "approved",
      title: title.trim().slice(0, 150),
      description: description.trim().slice(0, 5000),
      category,
      requiredSkills: skills,
      whatsappNumber: whatsappNumber ? String(whatsappNumber).trim() : "",
      creatorId: req.dbUser._id,
      members: [req.dbUser._id],
      teamSize: size,
      existingMembersCount: existing,
      isOpen: totalFilled < size,
      status: "active",
      startDate: new Date(),
      deadline: deadlineDate,
    });

    // Create project chat conversation
    await Conversation.create({
      type: "project",
      projectId: project._id,
      title: project.title,
      participants: [req.dbUser._id],
    });

    // Log activity
    await logActivity({
      projectId: project._id,
      userId: req.dbUser._id,
      action: "project_created",
      details: `Project "${project.title}" created`,
    });

    res.status(201).json({ project });
  } catch (error) {
    console.error("create project:", error);
    res.status(500).json({ message: "Failed to create project" });
  }
});

// ── List projects (with search, category filter, deadline filter, pagination) ─
router.get("/", async (req, res) => {
  try {
    const { q, category, skill, sort = "newest", page = 1, limit = 20 } = req.query;
    const filter = listedFilter(req);
    if (skill && PREDEFINED_SKILLS.includes(String(skill))) {
      filter.requiredSkills = String(skill);
    }
    const SORTS = {
      newest: { featured: -1, createdAt: -1 },
      deadline: { deadline: 1 },
      teamSize: { teamSize: -1, createdAt: -1 },
    };
    const sortBy = SORTS[sort] || SORTS.newest;

    if (q && String(q).trim()) {
      const safe = escapeRegex(String(q).trim().slice(0, 100));
      filter.$or = [
        { title: { $regex: safe, $options: "i" } },
        { description: { $regex: safe, $options: "i" } },
      ];
    }
    if (category && category !== "All") {
      filter.category = String(category);
    }

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(50, Math.max(1, parseInt(limit, 10) || 20));
    const skip = (pageNum - 1) * limitNum;

    const [projects, total] = await Promise.all([
      Project.find(filter)
        .populate("creatorId", "name college")
        .sort(sortBy)
        .skip(skip)
        .limit(limitNum)
        .lean(),
      Project.countDocuments(filter),
    ]);

    res.json({
      projects,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: Math.ceil(total / limitNum),
        hasNext: pageNum * limitNum < total,
        hasPrev: pageNum > 1,
      },
    });
  } catch (error) {
    console.error("list projects:", error);
    res.status(500).json({ message: "Failed to load projects" });
  }
});

// ── Get project workspace (consolidated data for workspace tabs) ───────────
router.get("/:id/workspace", async (req, res) => {
  try {
    const project = await Project.findById(req.params.id)
      .populate("creatorId", "name email college branch skills github linkedin")
      .populate("members", "name email college branch skills github linkedin")
      .lean();

    if (!project) {
      return res.status(404).json({ message: "Project not found" });
    }

    const userId = req.dbUser._id.toString();
    const isOwner = (project.creatorId?._id || project.creatorId).toString() === userId;
    const isMember = project.members.some(
      (m) => (m._id || m).toString() === userId
    );

    if (!isMember) {
      return res.status(403).json({ message: "Only team members can access the workspace" });
    }

    // Load tasks summary, milestones, resources, activities, meetings, join requests if owner
    const [tasks, milestones, resources, activities, meetings, pendingRequests] = await Promise.all([
      Task.find({ projectId: project._id })
        .populate("assigneeId", "name")
        .sort({ order: 1, createdAt: -1 })
        .lean(),
      Milestone.find({ projectId: project._id })
        .populate("responsibleMemberId", "name")
        .sort({ dueDate: 1 })
        .lean(),
      Resource.find({ projectId: project._id })
        .populate("uploadedById", "name")
        .sort({ createdAt: -1, _id: -1 })
        .lean(),
      Activity.find({ projectId: project._id })
        .populate("userId", "name")
        .sort({ createdAt: -1 })
        .limit(20)
        .lean(),
      Meeting.find({ projectId: project._id })
        .populate("organizerId", "name")
        .sort({ date: 1, startTime: 1 })
        .lean(),
      isOwner
        ? JoinRequest.find({ projectId: project._id, status: "pending" })
            .populate("studentId", "name email college branch skills")
            .lean()
        : [],
    ]);

    const totalTasks = tasks.length;
    const completedTasks = tasks.filter((t) => t.status === "completed").length;
    const progressPercentage =
      totalTasks === 0 ? 0 : Math.round((completedTasks / totalTasks) * 100);

    res.json({
      project,
      isOwner,
      isMember,
      tasks,
      milestones,
      resources,
      activities,
      meetings,
      pendingRequests,
      stats: {
        totalTasks,
        completedTasks,
        progressPercentage,
        totalMilestones: milestones.length,
        completedMilestones: milestones.filter((m) => m.status === "completed").length,
      },
    });
  } catch (error) {
    console.error("get project workspace:", error);
    res.status(500).json({ message: "Failed to load project workspace" });
  }
});

// ── Get project by id ──────────────────────────────────────────────────────
router.get("/:id", async (req, res) => {
  try {
    const project = await Project.findById(req.params.id)
      .populate("creatorId", "name email college branch skills github linkedin")
      .populate("members", "name email college branch skills github linkedin")
      .lean();

    if (!project) {
      return res.status(404).json({ message: "Project not found" });
    }

    if (!canSeeUnapproved(req, req.projectMeta)) {
      return res.status(404).json({ message: "Project not found" });
    }

    const isMember = project.members.some(
      (m) => (m._id || m).toString() === req.dbUser._id.toString()
    );
    if (!isMember) {
      delete project.whatsappNumber;
      // Privacy: only teammates see each other's email addresses
      stripEmail(project.creatorId);
      project.members.forEach(stripEmail);
    }

    const [existingRequest, invitation] = await Promise.all([
      JoinRequest.findOne({ projectId: project._id, studentId: req.dbUser._id }).lean(),
      Invitation.findOne({ projectId: project._id, inviteeId: req.dbUser._id, status: "pending" }).lean(),
    ]);

    res.json({
      project,
      joinRequest: existingRequest,
      invitation,
    });
  } catch (error) {
    console.error("get project:", error);
    res.status(500).json({ message: "Failed to load project" });
  }
});

// ── Edit project (owner only) ──────────────────────────────────────────────
router.put("/:id", async (req, res) => {
  try {
    const project = await Project.findById(req.params.id);
    if (!project) {
      return res.status(404).json({ message: "Project not found" });
    }

    if (project.creatorId.toString() !== req.dbUser._id.toString()) {
      return res.status(403).json({ message: "Only the owner can edit this project" });
    }

    const {
      title,
      description,
      category,
      requiredSkills,
      teamSize,
      existingMembersCount,
      deadline,
      whatsappNumber,
      isOpen,
      status,
    } = req.body;

    if (category && !PROJECT_CATEGORIES.includes(category)) {
      return res.status(400).json({ message: "Invalid category" });
    }

    if (requiredSkills) {
      const skills = Array.isArray(requiredSkills) ? requiredSkills : [];
      if (skills.some((s) => !PREDEFINED_SKILLS.includes(s))) {
        return res.status(400).json({ message: "Invalid required skills" });
      }
      project.requiredSkills = skills;
    }

    if (teamSize !== undefined) {
      const size = Number(teamSize);
      if (!Number.isInteger(size) || size < 2) {
        return res.status(400).json({ message: "Team size must be an integer of at least 2" });
      }
        if (size < project.members.length) {
        return res.status(400).json({
          message: `Team size cannot be less than current member count (${project.members.length})`,
        });
      }
      project.teamSize = size;
    }

    if (existingMembersCount !== undefined) {
      const existing = Math.max(0, parseInt(existingMembersCount, 10) || 0);
      const totalFilled = existing + project.members.length;
      if (totalFilled > project.teamSize) {
        return res.status(400).json({
          message: `Existing offline members + platform members (${totalFilled}) exceeds team size (${project.teamSize})`,
        });
      }
      project.existingMembersCount = existing;
    }

    if (deadline !== undefined) {
      const deadlineDate = new Date(deadline);
      if (isNaN(deadlineDate.getTime())) {
        return res.status(400).json({ message: "Invalid deadline date" });
      }
      project.deadline = deadlineDate;
    }

    if (whatsappNumber !== undefined) {
      const num = String(whatsappNumber).trim();
      if (num && !/^[+\d\s\-().]{7,20}$/.test(num)) {
        return res.status(400).json({ message: "Invalid WhatsApp number format" });
      }
      project.whatsappNumber = num;
    }

    const { showcase } = req.body;
    if (showcase !== undefined && showcase !== null) {
      if (typeof showcase !== "object") return res.status(400).json({ message: "Invalid showcase" });
      for (const key of ["repoUrl", "demoUrl"]) {
        if (showcase[key] !== undefined) {
          if (showcase[key] && !isSafeHttpUrl(showcase[key])) {
            return res.status(400).json({ message: `${key} must be a valid http(s) URL` });
          }
          project.showcase[key] = cleanString(showcase[key], 500);
        }
      }
      if (showcase.summary !== undefined) project.showcase.summary = cleanString(showcase.summary, 2000);
      if (showcase.isPublic !== undefined) project.showcase.isPublic = Boolean(showcase.isPublic);
    }

    if (title !== undefined) {
      if (typeof title !== "string" || !title.trim()) {
        return res.status(400).json({ message: "Title cannot be empty" });
      }
      project.title = title.trim().slice(0, 150);
    }
    if (description !== undefined) {
      if (typeof description !== "string" || !description.trim()) {
        return res.status(400).json({ message: "Description cannot be empty" });
      }
      project.description = description.trim().slice(0, 5000);
    }
    if (status !== undefined && ["planning", "active", "completed", "paused"].includes(status)) {
      project.status = status;
    }

    // Offline + platform members must still fit after all changes are applied
    const filledAfter = (project.existingMembersCount || 0) + project.members.length;
    if (filledAfter > project.teamSize) {
      return res.status(400).json({
        message: `Filled spots (${filledAfter}) exceed team size (${project.teamSize})`,
      });
    }

    if (isOpen !== undefined) {
      const totalFilled = (project.existingMembersCount || 0) + project.members.length;
      if (isOpen && totalFilled >= project.teamSize) {
        return res.status(400).json({ message: "Cannot reopen a full team. Increase team size first." });
      }
      project.isOpen = Boolean(isOpen);
    }

    // Auto-recalculate isOpen based on total filled vs teamSize
    if (teamSize !== undefined || existingMembersCount !== undefined) {
      const totalFilled = (project.existingMembersCount || 0) + project.members.length;
      project.isOpen = totalFilled < project.teamSize;
    }

    await project.save();

    await logActivity({
      projectId: project._id,
      userId: req.dbUser._id,
      action: "project_updated",
      details: "Updated project details",
    });

    const populated = await Project.findById(project._id)
      .populate("creatorId", "name email college branch skills github linkedin")
      .populate("members", "name email college branch skills")
      .lean();

    res.json({ project: populated });
  } catch (error) {
    console.error("edit project:", error);
    res.status(500).json({ message: "Failed to update project" });
  }
});

// ── Transfer Ownership (owner only) ────────────────────────────────────────
router.post("/:id/transfer-ownership", async (req, res) => {
  try {
    const project = await Project.findById(req.params.id);
    if (!project) {
      return res.status(404).json({ message: "Project not found" });
    }

    if (project.creatorId.toString() !== req.dbUser._id.toString()) {
      return res.status(403).json({ message: "Only the owner can transfer ownership" });
    }

    const { newOwnerId } = req.body;
    if (!newOwnerId || !isValidObjectId(newOwnerId)) {
      return res.status(400).json({ message: "New owner ID required" });
    }

    if (!project.members.map(String).includes(newOwnerId.toString())) {
      return res.status(400).json({ message: "New owner must be an existing team member" });
    }

    project.creatorId = newOwnerId;
    await project.save();

    const newOwner = await User.findById(newOwnerId);

    await logActivity({
      projectId: project._id,
      userId: req.dbUser._id,
      action: "project_updated",
      details: `Transferred ownership to ${newOwner?.name || "a member"}`,
    });

    await createNotification({
      recipientId: newOwnerId,
      senderId: req.dbUser._id,
      type: "project_updated",
      title: "Project Ownership Transferred",
      message: `${req.dbUser.name} transferred ownership of "${project.title}" to you.`,
      link: `/projects/${project._id}`,
      projectId: project._id,
    });

    res.json({ message: "Ownership transferred successfully", project });
  } catch (error) {
    console.error("transfer ownership:", error);
    res.status(500).json({ message: "Failed to transfer ownership" });
  }
});

// ── Remove Member (owner only) ─────────────────────────────────────────────
router.delete("/:id/members/:memberId", async (req, res, next) => {
  // BUG FIX: this route was registered before DELETE /:id/members/me, so
  // "me" was treated as a memberId and every "Leave project" call got a 403.
  if (req.params.memberId === "me") return next();
  try {
    if (!isValidObjectId(req.params.memberId)) {
      return res.status(400).json({ message: "Invalid member id" });
    }
    const project = await Project.findById(req.params.id);
    if (!project) {
      return res.status(404).json({ message: "Project not found" });
    }

    if (project.creatorId.toString() !== req.dbUser._id.toString()) {
      return res.status(403).json({ message: "Only the owner can remove members" });
    }

    const memberId = req.params.memberId;
    if (project.creatorId.toString() === memberId) {
      return res.status(400).json({ message: "Cannot remove project owner. Transfer ownership first." });
    }

    if (!project.members.map(String).includes(memberId)) {
      return res.status(400).json({ message: "User is not a member of this project" });
    }

    project.members = project.members.filter((m) => m.toString() !== memberId);

    // Reopen project if spots freed
    const totalFilled = (project.existingMembersCount || 0) + project.members.length;
    if (totalFilled < project.teamSize) {
      project.isOpen = true;
    }

    await project.save();

    // Also remove from project conversation
    await Conversation.updateOne(
      { type: "project", projectId: project._id },
      { $pull: { participants: memberId } }
    );
    await evictFromProjectRooms(project._id, memberId);

    // Update join request status
    await JoinRequest.updateOne(
      { projectId: project._id, studentId: memberId },
      { status: "rejected" }
    );

    const removedUser = await User.findById(memberId);

    await logActivity({
      projectId: project._id,
      userId: req.dbUser._id,
      action: "member_removed",
      details: `Removed ${removedUser?.name || "a member"} from the team`,
    });

    await createNotification({
      recipientId: memberId,
      senderId: req.dbUser._id,
      type: "member_removed",
      title: "Removed from Project",
      message: `You were removed from "${project.title}" by the owner.`,
      link: `/projects/${project._id}`,
      projectId: project._id,
    });

    res.json({ message: "Member removed successfully", project });
  } catch (error) {
    console.error("remove member:", error);
    res.status(500).json({ message: "Failed to remove member" });
  }
});

// ── Join project ───────────────────────────────────────────────────────────
router.post("/:id/join", async (req, res) => {
  try {
    const project = await Project.findById(req.params.id);
    if (!project) {
      return res.status(404).json({ message: "Project not found" });
    }

    if (project.approvalStatus !== "approved") {
      return res.status(400).json({ message: "This project is awaiting campus approval" });
    }
    if (!project.isOpen) {
      return res.status(400).json({ message: "This project is no longer accepting members" });
    }

    if (project.deadline < new Date()) {
      return res.status(400).json({ message: "This project's deadline has passed" });
    }

    const userId = req.dbUser._id.toString();
    if (project.members.map(String).includes(userId)) {
      return res.status(400).json({ message: "You are already a member" });
    }

    const existing = await JoinRequest.findOne({
      projectId: project._id,
      studentId: req.dbUser._id,
    });

    if (existing) {
      if (existing.status === "pending") {
        return res.status(400).json({ message: "Request already pending" });
      }
      if (existing.status === "accepted") {
        return res.status(400).json({ message: "You are already accepted" });
      }
      existing.status = "pending";
      await existing.save();

      // Notify owner
      await createNotification({
        recipientId: project.creatorId,
        senderId: req.dbUser._id,
        type: "join_request_received",
        title: "Join Request Received",
        message: `${req.dbUser.name} requested to join "${project.title}"`,
        link: `/projects/${project._id}/requests`,
        projectId: project._id,
      });

      return res.status(201).json({ joinRequest: existing });
    }

    const joinRequest = await JoinRequest.create({
      projectId: project._id,
      studentId: req.dbUser._id,
      status: "pending",
    });

    // Notify owner
    await createNotification({
      recipientId: project.creatorId,
      senderId: req.dbUser._id,
      type: "join_request_received",
      title: "Join Request Received",
      message: `${req.dbUser.name} requested to join "${project.title}"`,
      link: `/projects/${project._id}/requests`,
      projectId: project._id,
    });

    res.status(201).json({ joinRequest });
  } catch (error) {
    console.error("join project:", error);
    res.status(500).json({ message: "Failed to send join request" });
  }
});

// ── Leave project (member only, not owner) ─────────────────────────────────
router.delete("/:id/members/me", async (req, res) => {
  try {
    const project = await Project.findById(req.params.id);
    if (!project) {
      return res.status(404).json({ message: "Project not found" });
    }

    const userId = req.dbUser._id.toString();

    if (project.creatorId.toString() === userId) {
      return res.status(400).json({
        message: "Project owner cannot leave. Transfer ownership or delete the project instead.",
      });
    }

    if (!project.members.map(String).includes(userId)) {
      return res.status(400).json({ message: "You are not a member of this project" });
    }

    project.members = project.members.filter((m) => m.toString() !== userId);

    const totalFilled = (project.existingMembersCount || 0) + project.members.length;
    if (totalFilled < project.teamSize) {
      project.isOpen = true;
    }

    await project.save();

    await JoinRequest.updateOne(
      { projectId: project._id, studentId: req.dbUser._id },
      { status: "rejected" }
    );

    // Remove from project conversation
    await Conversation.updateOne(
      { type: "project", projectId: project._id },
      { $pull: { participants: req.dbUser._id } }
    );
    await evictFromProjectRooms(project._id, req.dbUser._id);

    await logActivity({
      projectId: project._id,
      userId: req.dbUser._id,
      action: "member_left",
      details: `${req.dbUser.name} left the project`,
    });

    await createNotification({
      recipientId: project.creatorId,
      senderId: req.dbUser._id,
      type: "member_removed",
      title: "Member Left Team",
      message: `${req.dbUser.name} left "${project.title}".`,
      link: `/projects/${project._id}`,
      projectId: project._id,
    });

    res.json({ message: "You have left the project" });
  } catch (error) {
    console.error("leave project:", error);
    res.status(500).json({ message: "Failed to leave project" });
  }
});

// ── Get join requests (owner only) ─────────────────────────────────────────
router.get("/:id/requests", async (req, res) => {
  try {
    const project = await Project.findById(req.params.id);
    if (!project) {
      return res.status(404).json({ message: "Project not found" });
    }

    if (project.creatorId.toString() !== req.dbUser._id.toString()) {
      return res.status(403).json({ message: "Only the owner can view join requests" });
    }

    const requests = await JoinRequest.find({ projectId: project._id })
      .populate("studentId", "name email college branch year bio skills github linkedin")
      .sort({ createdAt: -1 })
      .lean();

    res.json({ project, requests });
  } catch (error) {
    console.error("get requests:", error);
    res.status(500).json({ message: "Failed to load join requests" });
  }
});

// ── Suggested teammates (owner only) — skill-matched students to invite ────
router.get("/:id/suggested-members", async (req, res) => {
  try {
    const project = await Project.findById(req.params.id).lean();
    if (project.creatorId.toString() !== req.dbUser._id.toString()) {
      return res.status(403).json({ message: "Only the owner can see suggestions" });
    }

    const required = project.requiredSkills || [];
    const [requested, invited] = await Promise.all([
      JoinRequest.find({ projectId: project._id, status: { $in: ["pending", "accepted"] } }).distinct("studentId"),
      Invitation.find({ projectId: project._id, status: "pending" }).distinct("inviteeId"),
    ]);
    const exclude = [...project.members, ...requested, ...invited];

    const candidates = await User.find({
      campusId: req.campus._id,
      _id: { $nin: exclude },
      isSuspended: false,
      openToInvites: { $ne: false },
      ...(required.length ? { skills: { $in: required } } : {}),
    })
      .select("name branch year skills bio availability experienceLevel github")
      .limit(300)
      .lean();

    const suggestions = candidates
      .map((u) => {
        const matched = required.filter((s) => (u.skills || []).includes(s));
        const skillScore = required.length ? matched.length / required.length : 0.5;
        const hours = u.availability?.hoursPerWeek || 0;
        const availabilityScore = hours >= 10 ? 1 : hours >= 5 ? 0.6 : hours > 0 ? 0.3 : 0.2;
        const matchScore = Math.round((skillScore * 0.8 + availabilityScore * 0.2) * 100);
        return {
          user: u,
          matchScore,
          matchedSkills: matched,
          missingSkills: required.filter((s) => !matched.includes(s)),
        };
      })
      .sort((a, b) => b.matchScore - a.matchScore)
      .slice(0, 12);

    res.json({ suggestions, spotsLeft: Math.max(0, project.teamSize - filledSpots(project)) });
  } catch (error) {
    console.error("GET /projects/:id/suggested-members error:", error);
    res.status(500).json({ message: "Failed to load suggestions" });
  }
});

// ── Invitations (owner only) ───────────────────────────────────────────────
router.get("/:id/invitations", async (req, res) => {
  try {
    if (req.projectMeta.creatorId.toString() !== req.dbUser._id.toString()) {
      return res.status(403).json({ message: "Only the owner can view invitations" });
    }
    const invitations = await Invitation.find({ projectId: req.params.id })
      .populate("inviteeId", "name branch year skills")
      .sort({ createdAt: -1 })
      .lean();
    res.json({ invitations });
  } catch (error) {
    console.error("GET /projects/:id/invitations error:", error);
    res.status(500).json({ message: "Failed to load invitations" });
  }
});

router.post("/:id/invitations", async (req, res) => {
  try {
    const project = await Project.findById(req.params.id);
    if (project.creatorId.toString() !== req.dbUser._id.toString()) {
      return res.status(403).json({ message: "Only the owner can invite members" });
    }
    if (project.approvalStatus !== "approved") {
      return res.status(400).json({ message: "Invites open once your project is approved" });
    }
    if (!project.isOpen || filledSpots(project) >= project.teamSize) {
      return res.status(400).json({ message: "Your team is already full" });
    }

    const { inviteeId } = req.body;
    if (!isValidObjectId(inviteeId)) return res.status(400).json({ message: "Invalid student" });

    const invitee = await User.findOne({ _id: inviteeId, campusId: req.campus._id, isSuspended: false });
    if (!invitee) return res.status(404).json({ message: "Student not found on your campus" });
    if (invitee.openToInvites === false) {
      return res.status(400).json({ message: "This student isn't accepting invitations" });
    }
    if (project.members.map(String).includes(inviteeId)) {
      return res.status(400).json({ message: "Already a team member" });
    }

    let invitation;
    try {
      invitation = await Invitation.create({
        projectId: project._id,
        inviterId: req.dbUser._id,
        inviteeId: invitee._id,
        message: cleanString(req.body.message, 500),
      });
    } catch (err) {
      if (err.code === 11000) return res.status(409).json({ message: "Already invited" });
      throw err;
    }

    await createNotification({
      recipientId: invitee._id,
      senderId: req.dbUser._id,
      type: "invitation_received",
      title: "You're invited to a team ✨",
      message: `${req.dbUser.name} invited you to join "${project.title}"`,
      link: `/projects/${project._id}`,
      projectId: project._id,
    });

    res.status(201).json({ invitation });
  } catch (error) {
    console.error("POST /projects/:id/invitations error:", error);
    res.status(500).json({ message: "Failed to send invitation" });
  }
});

router.delete("/:id/invitations/:invitationId", async (req, res) => {
  try {
    if (req.projectMeta.creatorId.toString() !== req.dbUser._id.toString()) {
      return res.status(403).json({ message: "Only the owner can cancel invitations" });
    }
    if (!isValidObjectId(req.params.invitationId)) return res.status(400).json({ message: "Invalid invitation" });
    const inv = await Invitation.findOneAndUpdate(
      { _id: req.params.invitationId, projectId: req.params.id, status: "pending" },
      { status: "cancelled" },
      { new: true }
    );
    if (!inv) return res.status(404).json({ message: "Invitation not found" });
    res.json({ invitation: inv });
  } catch (error) {
    console.error("DELETE invitation error:", error);
    res.status(500).json({ message: "Failed to cancel invitation" });
  }
});

// ── Delete project (owner only, cascades all related data) ─────────────────
router.delete("/:id", async (req, res) => {
  try {
    const project = await Project.findById(req.params.id);
    if (!project) {
      return res.status(404).json({ message: "Project not found" });
    }

    if (project.creatorId.toString() !== req.dbUser._id.toString()) {
      return res.status(403).json({ message: "Only the owner can delete this project" });
    }

    const projectId = project._id;

    // Cascade delete: requests, tasks, milestones, resources, activities, meetings, conversation & messages
    await Promise.all([
      JoinRequest.deleteMany({ projectId }),
      Invitation.deleteMany({ projectId }),
      Task.deleteMany({ projectId }),
      Milestone.deleteMany({ projectId }),
      Resource.deleteMany({ projectId }),
      Activity.deleteMany({ projectId }),
      Meeting.deleteMany({ projectId }),
    ]);

    const conv = await Conversation.findOne({ type: "project", projectId });
    if (conv) {
      await Message.deleteMany({ conversationId: conv._id });
      await conv.deleteOne();
    }

    await project.deleteOne();

    res.json({ message: "Project and all associated data deleted successfully" });
  } catch (error) {
    console.error("delete project:", error);
    res.status(500).json({ message: "Failed to delete project" });
  }
});

export default router;
