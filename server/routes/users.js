import express from "express";
import { PREDEFINED_SKILLS } from "../constants/skills.js";
import User from "../models/User.js";
import Project from "../models/Project.js";
import JoinRequest from "../models/JoinRequest.js";
import Task from "../models/Task.js";
import Notification from "../models/Notification.js";
import Invitation from "../models/Invitation.js";
import { escapeRegex, isSafeHttpUrl, cleanString } from "../utils/validation.js";

const router = express.Router();

/** The signed-in user's own profile, without internal fields (unsubscribe token). */
function selfView(user) {
  const obj = typeof user?.toObject === "function" ? user.toObject() : { ...user };
  delete obj.emailToken;
  return obj;
}

// ── Search users for starting Direct Messages or Invitations ────────────────
router.get("/search", async (req, res) => {
  try {
    if (!req.campus) return res.json({ users: [] });
    const { q } = req.query;
    if (!q || String(q).trim().length < 2) {
      return res.json({ users: [] });
    }

    // Escaped: raw user input in a RegExp allowed regex injection / ReDoS
    const searchRegex = new RegExp(escapeRegex(String(q).trim().slice(0, 100)), "i");
    // Scoped to the student's own campus; email is searchable but never returned
    const users = await User.find({
      _id: { $ne: req.dbUser._id },
      campusId: req.campus._id,
      isSuspended: false,
      $or: [
        { name: searchRegex },
        { email: searchRegex },
        { branch: searchRegex },
        { skills: searchRegex },
      ],
    })
      .select("name college branch year skills experienceLevel availability")
      .limit(20)
      .lean();

    res.json({ users });
  } catch (err) {
    console.error("GET /api/users/search error:", err);
    res.status(500).json({ message: "Failed to search users" });
  }
});

router.get("/me", async (req, res) => {
  try {
    const [createdCount, membershipCount, assignedTaskCount, unreadNotifCount] = await Promise.all([
      Project.countDocuments({ creatorId: req.dbUser._id }),
      Project.countDocuments({ members: req.dbUser._id }),
      Task.countDocuments({ assigneeId: req.dbUser._id, status: { $ne: "completed" } }),
      Notification.countDocuments({ recipientId: req.dbUser._id, read: false }),
    ]);

    res.json({
      user: selfView(req.dbUser),
      metrics: {
        projectsCreated: createdCount,
        activeMemberships: membershipCount,
        openTasks: assignedTaskCount,
        unreadNotifications: unreadNotifCount,
      },
    });
  } catch (err) {
    console.error("GET /api/users/me error:", err);
    res.status(500).json({ message: "Failed to load user info" });
  }
});

router.get("/me/notifications", async (req, res) => {
  try {
    const userId = req.dbUser._id;

    // Get all projects owned by this user
    const ownedProjects = await Project.find({ creatorId: userId }).select("_id title").lean();
    const projectIds = ownedProjects.map((p) => p._id);

    // Get all pending join requests for those projects
    const pendingRequests = projectIds.length
      ? await JoinRequest.find({
          projectId: { $in: projectIds },
          status: "pending",
        })
          .populate("studentId", "name email college branch year skills")
          .sort({ createdAt: -1 })
          .lean()
      : [];

    const projectMap = {};
    ownedProjects.forEach((p) => {
      projectMap[p._id.toString()] = p.title;
    });

    const notifications = pendingRequests.map((reqItem) => ({
      ...reqItem,
      projectTitle: projectMap[reqItem.projectId.toString()] || "Unknown project",
    }));

    // Also get general unread notifications count
    const systemUnreadCount = await Notification.countDocuments({
      recipientId: userId,
      read: false,
    });

    res.json({
      notifications,
      count: notifications.length,
      systemUnreadCount,
    });
  } catch (err) {
    console.error("GET /api/users/me/notifications error:", err);
    res.status(500).json({ message: "Failed to load notifications" });
  }
});

router.get("/me/dashboard", async (req, res) => {
  try {
    const userId = req.dbUser._id;
    const now = new Date();

    const [createdProjects, applications, createdCount, membershipCount, myTasks, unreadNotifCount, pendingInvitations] =
      await Promise.all([
        Project.find({ creatorId: userId }).sort({ createdAt: -1 }).lean(),
        JoinRequest.find({ studentId: userId })
          .populate("projectId", "title isOpen category deadline")
          .sort({ createdAt: -1 })
          .lean(),
        Project.countDocuments({ creatorId: userId }),
        Project.countDocuments({ members: userId }),
        Task.find({ assigneeId: userId })
          .populate("projectId", "title category")
          .sort({ dueDate: 1 })
          .lean(),
        Notification.countDocuments({ recipientId: userId, read: false }),
        Invitation.countDocuments({ inviteeId: userId, status: "pending" }),
      ]);

    const projectIds = (createdProjects || []).map((p) => p._id);
    const pendingCounts = projectIds.length
      ? await JoinRequest.aggregate([
          { $match: { projectId: { $in: projectIds }, status: "pending" } },
          { $group: { _id: "$projectId", count: { $sum: 1 } } },
        ])
      : [];

    const pendingCountMap = {};
    pendingCounts.forEach(({ _id, count }) => {
      pendingCountMap[_id.toString()] = count;
    });

    const totalTasksAssigned = myTasks.length;
    const tasksCompleted = myTasks.filter((t) => t.status === "completed").length;
    const tasksOverdue = myTasks.filter(
      (t) => t.dueDate && new Date(t.dueDate) < now && t.status !== "completed"
    ).length;

    res.json({
      user: selfView(req.dbUser),
      metrics: {
        projectsCreated: createdCount,
        activeMemberships: membershipCount,
        tasksAssigned: totalTasksAssigned,
        tasksCompleted,
        tasksOverdue,
        unreadNotifications: unreadNotifCount,
        pendingInvitations,
      },
      createdProjects: (createdProjects || []).map((p) => ({
        ...p,
        pendingRequestsCount: pendingCountMap[p._id.toString()] || 0,
      })),
      applications: (applications || []).map((app) => ({
        _id: app._id,
        status: app.status,
        createdAt: app.createdAt,
        projectTitle: app.projectId?.title || "Deleted project",
        projectId: app.projectId?._id,
      })),
      myRecentTasks: myTasks.slice(0, 5),
    });
  } catch (err) {
    console.error("GET /api/users/me/dashboard error:", err);
    res.status(500).json({ message: "Failed to load dashboard data" });
  }
});

router.put("/profile", async (req, res) => {
  try {
    const {
      name,
      college,
      branch,
      year,
      bio,
      skills,
      interests,
      github,
      linkedin,
      experienceLevel,
      preferredCategories,
      learningGoals,
      availability,
      openToInvites,
      emailPrefs,
    } = req.body;

    if (skills && !Array.isArray(skills)) {
      return res.status(400).json({ message: "Skills must be an array" });
    }

    if (skills) {
      const invalid = skills.filter((s) => !PREDEFINED_SKILLS.includes(s));
      if (invalid.length) {
        return res.status(400).json({ message: "Invalid skills selected" });
      }
    }

    // SECURITY: github/linkedin are rendered as <a href>. Without this check a
    // "javascript:..." value became stored XSS for anyone viewing the profile
    // (e.g. a project owner reviewing join requests).
    for (const [field, value] of [["github", github], ["linkedin", linkedin]]) {
      if (value !== undefined && value !== "" && !isSafeHttpUrl(value)) {
        return res.status(400).json({ message: `${field} must be a valid http(s) URL` });
      }
    }

    if (name !== undefined && !cleanString(name, 100)) {
      return res.status(400).json({ message: "Name cannot be empty" });
    }

    const toStringList = (value, fallback) =>
      Array.isArray(value)
        ? value.filter((v) => typeof v === "string").map((v) => v.trim().slice(0, 60)).filter(Boolean).slice(0, 30)
        : typeof value === "string"
        ? value.split(",").map((v) => v.trim().slice(0, 60)).filter(Boolean).slice(0, 30)
        : fallback;

    const updated = await User.findByIdAndUpdate(
      req.dbUser._id,
      {
        name: name !== undefined ? cleanString(name, 100) : req.dbUser.name,
        college: college !== undefined ? cleanString(college, 150) : req.dbUser.college,
        branch: branch !== undefined ? cleanString(branch, 100) : req.dbUser.branch,
        year: year !== undefined ? cleanString(year, 30) : req.dbUser.year,
        bio: bio !== undefined ? cleanString(bio, 1000) : req.dbUser.bio,
        skills: skills !== undefined ? skills : req.dbUser.skills,
        interests: toStringList(interests, req.dbUser.interests),
        github: github !== undefined ? cleanString(github, 300) : req.dbUser.github,
        linkedin: linkedin !== undefined ? cleanString(linkedin, 300) : req.dbUser.linkedin,
        experienceLevel:
          experienceLevel && ["Beginner", "Intermediate", "Advanced"].includes(experienceLevel)
            ? experienceLevel
            : req.dbUser.experienceLevel || "Intermediate",
        preferredCategories: Array.isArray(preferredCategories)
          ? toStringList(preferredCategories, [])
          : req.dbUser.preferredCategories || [],
        learningGoals: toStringList(learningGoals, req.dbUser.learningGoals || []),
        availability:
          availability && typeof availability === "object"
            ? {
                hoursPerWeek: Math.min(60, Math.max(0, parseInt(availability.hoursPerWeek, 10) || 0)),
                preferredTime: ["", "mornings", "afternoons", "evenings", "weekends", "flexible"].includes(
                  availability.preferredTime
                )
                  ? availability.preferredTime
                  : "",
              }
            : req.dbUser.availability,
        openToInvites: openToInvites !== undefined ? Boolean(openToInvites) : req.dbUser.openToInvites,
        emailPrefs:
          emailPrefs && typeof emailPrefs === "object"
            ? {
                digest: emailPrefs.digest !== undefined ? Boolean(emailPrefs.digest) : req.dbUser.emailPrefs?.digest !== false,
                reminders: emailPrefs.reminders !== undefined ? Boolean(emailPrefs.reminders) : req.dbUser.emailPrefs?.reminders !== false,
                mentions: emailPrefs.mentions !== undefined ? Boolean(emailPrefs.mentions) : req.dbUser.emailPrefs?.mentions !== false,
              }
            : req.dbUser.emailPrefs,
      },
      { new: true, runValidators: true }
    );

    res.json({ user: selfView(updated) });
  } catch (err) {
    console.error("PUT /api/users/profile error:", err);
    res.status(500).json({ message: "Failed to update profile" });
  }
});

export default router;
