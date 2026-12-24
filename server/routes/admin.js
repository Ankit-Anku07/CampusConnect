import express from "express";
import mongoose from "mongoose";
import User from "../models/User.js";
import Project from "../models/Project.js";
import Task from "../models/Task.js";
import Report from "../models/Report.js";
import Message from "../models/Message.js";
import Campus from "../models/Campus.js";
import Announcement from "../models/Announcement.js";
import Notification from "../models/Notification.js";
import { createNotification } from "../utils/notifications.js";
import { escapeRegex, cleanString, isSafeHttpUrl, isValidObjectId } from "../utils/validation.js";
import { invalidateCampus, isValidDomain, normalizeDomain, publicCampus } from "../services/campus.js";
import { getIO } from "../socket.js";

/**
 * Campus admin console. Every query is scoped to req.campus — an admin of one
 * college can never see or touch another college's data.
 */
const router = express.Router();

for (const name of ["id"]) {
  router.param(name, (req, res, next, value) => {
    if (!isValidObjectId(value)) return res.status(400).json({ message: `Invalid ${name}` });
    next();
  });
}

const pageParams = (q, defLimit = 20) => {
  const page = Math.max(1, parseInt(q.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(q.limit, 10) || defLimit));
  return { page, limit, skip: (page - 1) * limit };
};

// ── GET /api/admin/overview — campus health dashboard ──────────────────────
router.get("/overview", async (req, res) => {
  try {
    const campusId = req.campus._id;
    const now = new Date();
    const weekAgo = new Date(now - 7 * 864e5);
    const eightWeeksAgo = new Date(now - 56 * 864e5);

    const campusProjectIds = await Project.find({ campusId }).distinct("_id");

    const [
      totalUsers,
      activeUsers7d,
      suspendedUsers,
      projectsByStatus,
      openProjects,
      pendingApprovals,
      openReports,
      tasksCompleted,
      signupsByWeek,
      projectsByCategory,
      topSkills,
    ] = await Promise.all([
      User.countDocuments({ campusId }),
      User.countDocuments({ campusId, lastActiveAt: { $gte: weekAgo } }),
      User.countDocuments({ campusId, isSuspended: true }),
      Project.aggregate([{ $match: { campusId } }, { $group: { _id: "$status", count: { $sum: 1 } } }]),
      Project.countDocuments({ campusId, isOpen: true, approvalStatus: "approved", deadline: { $gte: now } }),
      Project.countDocuments({ campusId, approvalStatus: "pending" }),
      Report.countDocuments({ campusId, status: "open" }),
      Task.countDocuments({ projectId: { $in: campusProjectIds }, status: "completed" }),
      User.aggregate([
        { $match: { campusId, createdAt: { $gte: eightWeeksAgo } } },
        { $group: { _id: { $dateTrunc: { date: "$createdAt", unit: "week" } }, count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]),
      Project.aggregate([
        { $match: { campusId } },
        { $group: { _id: "$category", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ]),
      User.aggregate([
        { $match: { campusId } },
        { $unwind: "$skills" },
        { $group: { _id: "$skills", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 10 },
      ]),
    ]);

    const totalProjects = projectsByStatus.reduce((s, p) => s + p.count, 0);

    res.json({
      campus: publicCampus(req.campus),
      seats: { used: totalUsers, limit: req.campus.seatLimit || 0 },
      metrics: {
        totalUsers,
        activeUsers7d,
        suspendedUsers,
        totalProjects,
        openProjects,
        pendingApprovals,
        openReports,
        tasksCompleted,
        engagementRate: totalUsers ? Math.round((activeUsers7d / totalUsers) * 100) : 0,
      },
      projectsByStatus: projectsByStatus.map((p) => ({ status: p._id, count: p.count })),
      signupsByWeek: signupsByWeek.map((w) => ({ week: w._id, count: w.count })),
      projectsByCategory: projectsByCategory.map((c) => ({ category: c._id, count: c.count })),
      topSkills: topSkills.map((s) => ({ skill: s._id, count: s.count })),
    });
  } catch (error) {
    console.error("GET /admin/overview error:", error);
    res.status(500).json({ message: "Failed to load campus overview" });
  }
});

// ── Members ────────────────────────────────────────────────────────────────
router.get("/users", async (req, res) => {
  try {
    const { page, limit, skip } = pageParams(req.query);
    const filter = { campusId: req.campus._id };
    if (req.query.q && String(req.query.q).trim()) {
      const rx = new RegExp(escapeRegex(String(req.query.q).trim().slice(0, 100)), "i");
      filter.$or = [{ name: rx }, { email: rx }, { branch: rx }];
    }
    if (req.query.role === "campus_admin" || req.query.role === "student") filter.role = req.query.role;
    if (req.query.status === "suspended") filter.isSuspended = true;
    if (req.query.status === "active") filter.isSuspended = false;

    const [users, total] = await Promise.all([
      User.find(filter)
        .select("name email branch year skills role isSuspended suspendedReason lastActiveAt createdAt")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      User.countDocuments(filter),
    ]);
    res.json({ users, total, page, totalPages: Math.ceil(total / limit) });
  } catch (error) {
    console.error("GET /admin/users error:", error);
    res.status(500).json({ message: "Failed to load users" });
  }
});

router.put("/users/:id", async (req, res) => {
  try {
    const target = await User.findOne({ _id: req.params.id, campusId: req.campus._id });
    if (!target) return res.status(404).json({ message: "User not found in your campus" });

    const isSelf = target._id.toString() === req.dbUser._id.toString();
    const { role, isSuspended, suspendedReason } = req.body;

    if (role !== undefined) {
      if (!["student", "campus_admin"].includes(role)) return res.status(400).json({ message: "Invalid role" });
      if (isSelf && role !== "campus_admin") {
        const admins = await User.countDocuments({ campusId: req.campus._id, role: "campus_admin" });
        if (admins <= 1) return res.status(400).json({ message: "You are the only admin — promote someone else first" });
      }
      target.role = role;
    }

    if (isSuspended !== undefined) {
      if (isSelf) return res.status(400).json({ message: "You can't suspend yourself" });
      target.isSuspended = Boolean(isSuspended);
      target.suspendedReason = target.isSuspended ? cleanString(suspendedReason, 300) : "";
      if (target.isSuspended) {
        // Kick their live sockets immediately
        getIO()?.in(`user_${target._id}`).disconnectSockets(true);
      }
    }

    await target.save();
    res.json({
      user: {
        _id: target._id,
        name: target.name,
        email: target.email,
        role: target.role,
        isSuspended: target.isSuspended,
        suspendedReason: target.suspendedReason,
      },
    });
  } catch (error) {
    console.error("PUT /admin/users/:id error:", error);
    res.status(500).json({ message: "Failed to update user" });
  }
});

// CSV export — campuses need this for reporting / accreditation
router.get("/export/users.csv", async (req, res) => {
  try {
    const users = await User.find({ campusId: req.campus._id })
      .select("name email branch year skills role isSuspended lastActiveAt createdAt")
      .sort({ createdAt: 1 })
      .lean();
    const projectCounts = await Project.aggregate([
      { $match: { campusId: req.campus._id } },
      { $unwind: "$members" },
      { $group: { _id: "$members", count: { $sum: 1 } } },
    ]);
    const countMap = new Map(projectCounts.map((p) => [p._id.toString(), p.count]));

    // Quote every cell and neutralise spreadsheet formula injection (=, +, -, @)
    const cell = (v) => {
      let s = v === null || v === undefined ? "" : String(v);
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
      return `"${s.replace(/"/g, '""')}"`;
    };
    const header = ["Name", "Email", "Branch", "Year", "Skills", "Role", "Suspended", "Projects", "Last active", "Joined"];
    const rows = users.map((u) =>
      [
        u.name,
        u.email,
        u.branch,
        u.year,
        (u.skills || []).join("; "),
        u.role,
        u.isSuspended ? "yes" : "no",
        countMap.get(u._id.toString()) || 0,
        u.lastActiveAt ? new Date(u.lastActiveAt).toISOString() : "",
        new Date(u.createdAt).toISOString(),
      ]
        .map(cell)
        .join(",")
    );
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${req.campus.slug}-members.csv"`);
    res.send([header.map(cell).join(","), ...rows].join("\n"));
  } catch (error) {
    console.error("GET /admin/export error:", error);
    res.status(500).json({ message: "Failed to export" });
  }
});

// ── Projects (approval queue, featuring) ───────────────────────────────────
router.get("/projects", async (req, res) => {
  try {
    const { page, limit, skip } = pageParams(req.query);
    const filter = { campusId: req.campus._id };
    if (["approved", "pending", "rejected"].includes(req.query.approvalStatus)) {
      filter.approvalStatus = req.query.approvalStatus;
    }
    if (req.query.q && String(req.query.q).trim()) {
      filter.title = { $regex: escapeRegex(String(req.query.q).trim().slice(0, 100)), $options: "i" };
    }
    const [projects, total] = await Promise.all([
      Project.find(filter)
        .select("title category status approvalStatus featured isOpen teamSize members existingMembersCount deadline createdAt creatorId")
        .populate("creatorId", "name email")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Project.countDocuments(filter),
    ]);
    res.json({ projects, total, page, totalPages: Math.ceil(total / limit) });
  } catch (error) {
    console.error("GET /admin/projects error:", error);
    res.status(500).json({ message: "Failed to load projects" });
  }
});

router.put("/projects/:id", async (req, res) => {
  try {
    const project = await Project.findOne({ _id: req.params.id, campusId: req.campus._id });
    if (!project) return res.status(404).json({ message: "Project not found in your campus" });

    const { approvalStatus, featured } = req.body;
    const previous = project.approvalStatus;

    if (approvalStatus !== undefined) {
      if (!["approved", "pending", "rejected"].includes(approvalStatus)) {
        return res.status(400).json({ message: "Invalid approval status" });
      }
      project.approvalStatus = approvalStatus;
    }
    if (featured !== undefined) project.featured = Boolean(featured);
    await project.save();

    if (approvalStatus && approvalStatus !== previous && approvalStatus !== "pending") {
      const approved = approvalStatus === "approved";
      await createNotification({
        recipientId: project.creatorId,
        senderId: req.dbUser._id,
        type: approved ? "project_approved" : "project_rejected",
        title: approved ? "Project approved ✅" : "Project not approved",
        message: approved
          ? `"${project.title}" is now visible to everyone on campus.`
          : `"${project.title}" was not approved by your campus admins.`,
        link: `/projects/${project._id}`,
        projectId: project._id,
      });
    }

    res.json({ project });
  } catch (error) {
    console.error("PUT /admin/projects/:id error:", error);
    res.status(500).json({ message: "Failed to update project" });
  }
});

// ── Moderation reports ─────────────────────────────────────────────────────
async function describeTargets(reports) {
  const ids = (type) => reports.filter((r) => r.targetType === type).map((r) => r.targetId);
  const [users, projects, messages] = await Promise.all([
    User.find({ _id: { $in: ids("user") } }).select("name email isSuspended").lean(),
    Project.find({ _id: { $in: ids("project") } }).select("title creatorId approvalStatus").populate("creatorId", "name").lean(),
    Message.find({ _id: { $in: ids("message") } }).select("text senderId isDeleted").populate("senderId", "name").lean(),
  ]);
  const map = new Map();
  users.forEach((u) => map.set(u._id.toString(), { label: u.name, sub: u.email, isSuspended: u.isSuspended }));
  projects.forEach((p) =>
    map.set(p._id.toString(), { label: p.title, sub: `by ${p.creatorId?.name || "unknown"}`, approvalStatus: p.approvalStatus })
  );
  messages.forEach((m) =>
    map.set(m._id.toString(), { label: (m.text || "").slice(0, 140), sub: `from ${m.senderId?.name || "unknown"}`, isDeleted: m.isDeleted })
  );
  return reports.map((r) => ({ ...r, target: map.get(r.targetId.toString()) || { label: "(deleted)", sub: "" } }));
}

router.get("/reports", async (req, res) => {
  try {
    const { page, limit, skip } = pageParams(req.query);
    const filter = { campusId: req.campus._id };
    if (["open", "resolved", "dismissed"].includes(req.query.status)) filter.status = req.query.status;
    const [reports, total] = await Promise.all([
      Report.find(filter)
        .populate("reporterId", "name email")
        .populate("resolvedBy", "name")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Report.countDocuments(filter),
    ]);
    res.json({ reports: await describeTargets(reports), total, page, totalPages: Math.ceil(total / limit) });
  } catch (error) {
    console.error("GET /admin/reports error:", error);
    res.status(500).json({ message: "Failed to load reports" });
  }
});

router.put("/reports/:id", async (req, res) => {
  try {
    const report = await Report.findOne({ _id: req.params.id, campusId: req.campus._id });
    if (!report) return res.status(404).json({ message: "Report not found" });

    const { status, action } = req.body;
    if (!["resolved", "dismissed"].includes(status)) {
      return res.status(400).json({ message: "Status must be resolved or dismissed" });
    }
    if (action && !["suspend_user", "hide_project", "delete_message"].includes(action)) {
      return res.status(400).json({ message: "Invalid action" });
    }

    // Optional enforcement action, always constrained to this campus
    if (status === "resolved" && action) {
      let offenderId = null;
      if (report.targetType === "user") offenderId = report.targetId;
      if (report.targetType === "project") {
        const p = await Project.findOne({ _id: report.targetId, campusId: req.campus._id });
        if (p && action === "hide_project") {
          p.approvalStatus = "rejected";
          p.isOpen = false;
          await p.save();
        }
        offenderId = p?.creatorId || null;
      }
      if (report.targetType === "message") {
        const m = await Message.findById(report.targetId);
        if (m && action === "delete_message") {
          m.isDeleted = true;
          m.text = "This message was removed by a moderator";
          m.attachments = [];
          await m.save();
          getIO()?.to(`conv_${m.conversationId}`).emit("message_deleted", { messageId: m._id });
        }
        offenderId = m?.senderId || null;
      }
      if (action === "suspend_user" && offenderId) {
        if (offenderId.toString() === req.dbUser._id.toString()) {
          return res.status(400).json({ message: "You can't suspend yourself" });
        }
        await User.updateOne(
          { _id: offenderId, campusId: req.campus._id },
          { isSuspended: true, suspendedReason: `Moderation: ${report.reason}` }
        );
        getIO()?.in(`user_${offenderId}`).disconnectSockets(true);
      }
    }

    report.status = status;
    report.resolutionNote = cleanString(req.body.resolutionNote, 1000);
    report.resolvedBy = req.dbUser._id;
    report.resolvedAt = new Date();
    await report.save();

    await createNotification({
      recipientId: report.reporterId,
      senderId: req.dbUser._id,
      type: "report_resolved",
      title: "Your report was reviewed",
      message:
        status === "resolved"
          ? "Thanks — your campus admins took action on your report."
          : "Your campus admins reviewed your report and closed it.",
      link: "/notifications",
    });

    res.json({ report });
  } catch (error) {
    console.error("PUT /admin/reports/:id error:", error);
    res.status(500).json({ message: "Failed to update report" });
  }
});

// ── Announcements ──────────────────────────────────────────────────────────
router.get("/announcements", async (req, res) => {
  try {
    const announcements = await Announcement.find({ campusId: req.campus._id })
      .populate("authorId", "name")
      .sort({ pinned: -1, createdAt: -1 })
      .limit(100)
      .lean();
    res.json({ announcements });
  } catch (error) {
    console.error("GET /admin/announcements error:", error);
    res.status(500).json({ message: "Failed to load announcements" });
  }
});

router.post("/announcements", async (req, res) => {
  try {
    const title = cleanString(req.body.title, 150);
    const body = cleanString(req.body.body, 3000);
    if (!title || !body) return res.status(400).json({ message: "Title and message are required" });

    const link = cleanString(req.body.link, 500);
    if (link && !isSafeHttpUrl(link)) return res.status(400).json({ message: "Link must be a valid http(s) URL" });

    let expiresAt = null;
    if (req.body.expiresAt) {
      expiresAt = new Date(req.body.expiresAt);
      if (isNaN(expiresAt.getTime())) return res.status(400).json({ message: "Invalid expiry date" });
    }

    const announcement = await Announcement.create({
      campusId: req.campus._id,
      authorId: req.dbUser._id,
      title,
      body,
      type: ["info", "event", "deadline", "urgent"].includes(req.body.type) ? req.body.type : "info",
      link,
      pinned: Boolean(req.body.pinned),
      expiresAt,
    });

    // Optional: push it into every member's notification inbox (batched)
    let notified = 0;
    if (req.body.notify) {
      const cursor = User.find({ campusId: req.campus._id, isSuspended: false, _id: { $ne: req.dbUser._id } })
        .select("_id")
        .lean()
        .cursor();
      let batch = [];
      for await (const u of cursor) {
        batch.push({
          recipientId: u._id,
          senderId: req.dbUser._id,
          type: "announcement",
          title: `📢 ${title}`,
          message: body.slice(0, 160),
          link: "/dashboard",
        });
        if (batch.length === 1000) {
          await Notification.insertMany(batch, { ordered: false });
          notified += batch.length;
          batch = [];
        }
      }
      if (batch.length) {
        await Notification.insertMany(batch, { ordered: false });
        notified += batch.length;
      }
    }

    const populated = await Announcement.findById(announcement._id).populate("authorId", "name").lean();
    getIO()?.to(`campus_${req.campus._id}`).emit("new_announcement", populated);

    res.status(201).json({ announcement: populated, notified });
  } catch (error) {
    console.error("POST /admin/announcements error:", error);
    res.status(500).json({ message: "Failed to post announcement" });
  }
});

router.delete("/announcements/:id", async (req, res) => {
  try {
    const deleted = await Announcement.findOneAndDelete({ _id: req.params.id, campusId: req.campus._id });
    if (!deleted) return res.status(404).json({ message: "Announcement not found" });
    res.json({ message: "Announcement deleted" });
  } catch (error) {
    console.error("DELETE /admin/announcements error:", error);
    res.status(500).json({ message: "Failed to delete announcement" });
  }
});

// ── Campus settings & branding ─────────────────────────────────────────────
router.get("/settings", async (req, res) => {
  const campus = await Campus.findById(req.campus._id).lean();
  res.json({ campus });
});

router.put("/settings", async (req, res) => {
  try {
    const campus = await Campus.findById(req.campus._id);
    const { name, branding = {}, settings = {}, emailDomains, openEnrollment } = req.body;

    if (name !== undefined) {
      const n = cleanString(name, 150);
      if (!n) return res.status(400).json({ message: "Campus name cannot be empty" });
      campus.name = n;
    }

    if (branding.primaryColor !== undefined) {
      if (!/^#[0-9a-fA-F]{6}$/.test(branding.primaryColor)) {
        return res.status(400).json({ message: "Brand color must be a hex value like #4f46e5" });
      }
      campus.branding.primaryColor = branding.primaryColor;
    }
    if (branding.logoUrl !== undefined) {
      if (branding.logoUrl && !isSafeHttpUrl(branding.logoUrl)) {
        return res.status(400).json({ message: "Logo must be an http(s) image URL" });
      }
      campus.branding.logoUrl = cleanString(branding.logoUrl, 500);
    }
    if (branding.tagline !== undefined) campus.branding.tagline = cleanString(branding.tagline, 120);

    if (settings.requireProjectApproval !== undefined) {
      campus.settings.requireProjectApproval = Boolean(settings.requireProjectApproval);
    }
    if (settings.maxTeamSize !== undefined) {
      const m = parseInt(settings.maxTeamSize, 10);
      if (!Number.isInteger(m) || m < 2 || m > 50) {
        return res.status(400).json({ message: "Max team size must be between 2 and 50" });
      }
      campus.settings.maxTeamSize = m;
    }

    if (emailDomains !== undefined) {
      if (!Array.isArray(emailDomains)) return res.status(400).json({ message: "emailDomains must be a list" });
      const domains = [...new Set(emailDomains.map(normalizeDomain).filter(Boolean))];
      const bad = domains.find((d) => !isValidDomain(d));
      if (bad) return res.status(400).json({ message: `"${bad}" is not a valid domain` });
      const clash = await Campus.findOne({ _id: { $ne: campus._id }, emailDomains: { $in: domains } }).select("name").lean();
      if (clash) return res.status(409).json({ message: "One of these domains already belongs to another campus" });
      campus.emailDomains = domains;
    }
    if (openEnrollment !== undefined) {
      // Only the platform owner may open a campus to everyone (it bypasses email verification)
      if (!req.isSuperAdmin) return res.status(403).json({ message: "Only the platform admin can change open enrollment" });
      campus.openEnrollment = Boolean(openEnrollment);
    }

    await campus.save();
    invalidateCampus(campus._id);
    getIO()?.to(`campus_${campus._id}`).emit("campus_updated", publicCampus(campus.toObject()));
    res.json({ campus });
  } catch (error) {
    if (error instanceof mongoose.Error.ValidationError) {
      return res.status(400).json({ message: "Invalid settings" });
    }
    console.error("PUT /admin/settings error:", error);
    res.status(500).json({ message: "Failed to save settings" });
  }
});

export default router;
