import Task from "../models/Task.js";
import Milestone from "../models/Milestone.js";
import Meeting from "../models/Meeting.js";
import Project from "../models/Project.js";
import User from "../models/User.js";
import Invitation from "../models/Invitation.js";
import Announcement from "../models/Announcement.js";
import Notification from "../models/Notification.js";
import Report from "../models/Report.js";
import { createNotification } from "../utils/notifications.js";
import { getCampusCached } from "./campus.js";
import { sendEmail, unsubscribeUrl, appUrl } from "./email.js";
import { layout, listSection, statsSection, plainList, esc } from "./emailTemplates.js";

const HOUR = 3600_000;
const DAY = 24 * HOUR;

const fmtWhen = (d, tz) =>
  new Date(d).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: tz || "UTC",
  });

/**
 * Atomically "claim" a reminder so it's sent exactly once, even when several
 * server instances run the scheduler at the same time.
 */
async function claim(Model, id, field, now) {
  const res = await Model.updateOne({ _id: id, [field]: null }, { $set: { [field]: now } });
  return res.modifiedCount === 1;
}

async function emailReminder(user, { subject, heading, intro, ctaUrl, ctaLabel, campusId }) {
  if (!user?.email || user.emailPrefs?.reminders === false || user.isSuspended) return;
  const campus = await getCampusCached(campusId || user.campusId);
  const unsubscribe = await unsubscribeUrl(user, "reminders");
  await sendEmail({
    to: user.email,
    subject,
    html: layout({ campus, preheader: intro, heading, intro: esc(intro), cta: { url: ctaUrl, label: ctaLabel }, unsubscribe, unsubscribeLabel: "Turn off reminder emails" }),
    text: `${heading}\n\n${intro}\n\n${ctaLabel}: ${ctaUrl}\n\nTurn off reminder emails: ${unsubscribe}`,
    unsubscribe,
  });
}

// ── Reminders: tasks due soon / overdue, milestones due, meetings starting ──
export async function runReminders(now = new Date()) {
  const stats = { taskDueSoon: 0, taskOverdue: 0, milestoneDue: 0, meetingSoon: 0 };
  const userFields = "name email emailPrefs emailToken campusId isSuspended";

  // 1) Tasks due in the next 24h
  const dueSoon = await Task.find({
    status: { $ne: "completed" },
    assigneeId: { $ne: null },
    dueDate: { $gt: now, $lte: new Date(now.getTime() + DAY) },
    "reminders.dueSoonAt": null,
  })
    .populate("assigneeId", userFields)
    .populate("projectId", "title campusId")
    .limit(500)
    .lean();

  for (const t of dueSoon) {
    if (!t.projectId || !(await claim(Task, t._id, "reminders.dueSoonAt", now))) continue;
    const hours = Math.max(1, Math.round((new Date(t.dueDate) - now) / HOUR));
    const link = `/projects/${t.projectId._id}?tab=tasks`;
    await createNotification({
      recipientId: t.assigneeId._id,
      type: "task_due_soon",
      title: "Task due soon ⏰",
      message: `"${t.title}" in ${t.projectId.title} is due in ${hours}h`,
      link,
      projectId: t.projectId._id,
    });
    await emailReminder(t.assigneeId, {
      subject: `⏰ Due in ${hours}h: ${t.title}`,
      heading: `"${t.title}" is due in ${hours} hours`,
      intro: `Your task in ${t.projectId.title} is due ${fmtWhen(t.dueDate)} (UTC).`,
      ctaUrl: appUrl(link),
      ctaLabel: "Open task board",
      campusId: t.projectId.campusId,
    });
    stats.taskDueSoon++;
  }

  // 2) Tasks that just became overdue (only the last 3 days, so old backlogs don't spam)
  const overdue = await Task.find({
    status: { $ne: "completed" },
    assigneeId: { $ne: null },
    dueDate: { $lte: now, $gt: new Date(now.getTime() - 3 * DAY) },
    "reminders.overdueAt": null,
  })
    .populate("assigneeId", userFields)
    .populate("projectId", "title campusId creatorId")
    .limit(500)
    .lean();

  for (const t of overdue) {
    if (!t.projectId || !(await claim(Task, t._id, "reminders.overdueAt", now))) continue;
    const link = `/projects/${t.projectId._id}?tab=tasks`;
    await createNotification({
      recipientId: t.assigneeId._id,
      type: "task_overdue",
      title: "Task overdue",
      message: `"${t.title}" in ${t.projectId.title} is past its due date`,
      link,
      projectId: t.projectId._id,
    });
    // Let the project lead know too (in-app only)
    if (String(t.projectId.creatorId) !== String(t.assigneeId._id)) {
      await createNotification({
        recipientId: t.projectId.creatorId,
        type: "task_overdue",
        title: "A team task is overdue",
        message: `"${t.title}" (assigned to ${t.assigneeId.name}) is overdue`,
        link,
        projectId: t.projectId._id,
      });
    }
    await emailReminder(t.assigneeId, {
      subject: `Overdue: ${t.title}`,
      heading: `"${t.title}" is overdue`,
      intro: `This task in ${t.projectId.title} was due ${fmtWhen(t.dueDate)} (UTC). Update it or let your team know if you're blocked.`,
      ctaUrl: appUrl(link),
      ctaLabel: "Update task",
      campusId: t.projectId.campusId,
    });
    stats.taskOverdue++;
  }

  // 3) Milestones due in the next 24h -> responsible member, else project lead
  const milestones = await Milestone.find({
    status: { $ne: "completed" },
    dueDate: { $gt: now, $lte: new Date(now.getTime() + DAY) },
    "reminders.dueSoonAt": null,
  })
    .populate("projectId", "title campusId creatorId")
    .limit(500)
    .lean();

  for (const m of milestones) {
    if (!m.projectId || !(await claim(Milestone, m._id, "reminders.dueSoonAt", now))) continue;
    const recipientId = m.responsibleMemberId || m.projectId.creatorId;
    const user = await User.findById(recipientId).select(userFields).lean();
    const link = `/projects/${m.projectId._id}?tab=milestones`;
    await createNotification({
      recipientId,
      type: "milestone_due",
      title: "Milestone due tomorrow 🎯",
      message: `"${m.title}" in ${m.projectId.title} is due within 24h`,
      link,
      projectId: m.projectId._id,
    });
    await emailReminder(user, {
      subject: `🎯 Milestone due soon: ${m.title}`,
      heading: `Milestone "${m.title}" is due soon`,
      intro: `${m.projectId.title} has a milestone due ${fmtWhen(m.dueDate)} (UTC).`,
      ctaUrl: appUrl(link),
      ctaLabel: "View milestones",
      campusId: m.projectId.campusId,
    });
    stats.milestoneDue++;
  }

  // 4) Meetings starting within the next hour -> every team member
  const meetings = await Meeting.find({
    status: "scheduled",
    startsAt: { $gt: now, $lte: new Date(now.getTime() + HOUR) },
    reminderSentAt: null,
  })
    .populate("projectId", "title campusId members")
    .limit(200)
    .lean();

  for (const mt of meetings) {
    if (!mt.projectId || !(await claim(Meeting, mt._id, "reminderSentAt", now))) continue;
    const minutes = Math.max(1, Math.round((new Date(mt.startsAt) - now) / 60000));
    const link = `/projects/${mt.projectId._id}?tab=meetings`;
    const members = await User.find({ _id: { $in: mt.projectId.members } }).select(userFields).lean();
    for (const u of members) {
      await createNotification({
        recipientId: u._id,
        type: "meeting_reminder",
        title: `Meeting in ${minutes} min`,
        message: `"${mt.title}" for ${mt.projectId.title} starts soon`,
        link,
        projectId: mt.projectId._id,
      });
      await emailReminder(u, {
        subject: `📅 Starting in ${minutes} min: ${mt.title}`,
        heading: `"${mt.title}" starts in ${minutes} minutes`,
        intro: `${mt.projectId.title} team meeting at ${fmtWhen(mt.startsAt, mt.timeZone)} (${mt.timeZone}).`,
        ctaUrl: mt.meetUrl && /^https?:\/\//i.test(mt.meetUrl) ? mt.meetUrl : appUrl(link),
        ctaLabel: "Join meeting",
        campusId: mt.projectId.campusId,
      });
    }
    stats.meetingSoon++;
  }

  return stats;
}

// ── Weekly digest ──────────────────────────────────────────────────────────
function digestDue(now) {
  const day = Number(process.env.DIGEST_DAY_UTC ?? 1); // 0=Sun … 1=Mon
  const hour = Number(process.env.DIGEST_HOUR_UTC ?? 3); // 03:00 UTC ≈ 08:30 IST
  return now.getUTCDay() === day && now.getUTCHours() >= hour;
}

/** Build one user's digest. Returns null when there's nothing worth sending. */
export async function buildDigest(user, now = new Date()) {
  const weekAgo = new Date(now.getTime() - 7 * DAY);
  const nextWeek = new Date(now.getTime() + 7 * DAY);
  const campus = await getCampusCached(user.campusId);
  if (!campus || campus.status !== "active") return null;

  const myProjectIds = await Project.find({ members: user._id }).distinct("_id");

  const [invitations, tasksDue, overdueCount, newProjects, announcements, unread] = await Promise.all([
    Invitation.find({ inviteeId: user._id, status: "pending" }).populate("projectId", "title").populate("inviterId", "name").limit(5).lean(),
    Task.find({ assigneeId: user._id, status: { $ne: "completed" }, dueDate: { $gte: now, $lte: nextWeek } })
      .populate("projectId", "title")
      .sort({ dueDate: 1 })
      .limit(6)
      .lean(),
    Task.countDocuments({ assigneeId: user._id, status: { $ne: "completed" }, dueDate: { $lt: now } }),
    Project.find({
      campusId: user.campusId,
      approvalStatus: "approved",
      isOpen: true,
      deadline: { $gte: now },
      createdAt: { $gte: weekAgo },
      members: { $ne: user._id },
      ...(user.skills?.length ? { requiredSkills: { $in: user.skills } } : {}),
    })
      .sort({ featured: -1, createdAt: -1 })
      .limit(5)
      .lean(),
    Announcement.find({
      campusId: user.campusId,
      createdAt: { $gte: weekAgo },
      $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
    })
      .sort({ pinned: -1, createdAt: -1 })
      .limit(3)
      .lean(),
    Notification.countDocuments({ recipientId: user._id, read: false }),
  ]);

  let adminStats = null;
  if (user.role === "campus_admin") {
    const [newStudents, newProjectsCount, openReports, pendingApprovals] = await Promise.all([
      User.countDocuments({ campusId: user.campusId, createdAt: { $gte: weekAgo } }),
      Project.countDocuments({ campusId: user.campusId, createdAt: { $gte: weekAgo } }),
      Report.countDocuments({ campusId: user.campusId, status: "open" }),
      Project.countDocuments({ campusId: user.campusId, approvalStatus: "pending" }),
    ]);
    adminStats = { newStudents, newProjectsCount, openReports, pendingApprovals };
  }

  const hasContent =
    invitations.length || tasksDue.length || overdueCount || newProjects.length || announcements.length || adminStats;
  if (!hasContent) return null;

  const lists = {
    invitations: invitations
      .filter((i) => i.projectId)
      .map((i) => ({ title: i.projectId.title, meta: `${i.inviterId?.name || "A project lead"} invited you`, url: appUrl(`/projects/${i.projectId._id}`) })),
    tasks: tasksDue.map((t) => ({
      title: t.title,
      meta: `${t.projectId?.title || ""} · due ${new Date(t.dueDate).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}`,
      url: appUrl(`/projects/${t.projectId?._id}?tab=tasks`),
    })),
    projects: newProjects.map((p) => {
      const matched = (p.requiredSkills || []).filter((s) => user.skills?.includes(s));
      return {
        title: p.title,
        meta: `${p.category}${matched.length ? ` · matches your ${matched.slice(0, 3).join(", ")}` : ""}`,
        url: appUrl(`/projects/${p._id}`),
      };
    }),
    announcements: announcements.map((a) => ({ title: a.title, meta: a.body.slice(0, 120), url: appUrl("/dashboard") })),
  };

  const first = (user.name || "there").split(" ")[0];
  const summary = [
    lists.invitations.length && `${lists.invitations.length} team invitation${lists.invitations.length > 1 ? "s" : ""}`,
    lists.tasks.length && `${lists.tasks.length} task${lists.tasks.length > 1 ? "s" : ""} due this week`,
    lists.projects.length && `${lists.projects.length} new project${lists.projects.length > 1 ? "s" : ""} matching your skills`,
  ].filter(Boolean);

  return { campus, first, lists, overdueCount, unread, adminStats, summary };
}

export async function sendDigest(user, now = new Date()) {
  const d = await buildDigest(user, now);
  if (!d) return false;
  const unsubscribe = await unsubscribeUrl(user, "digest");

  const sections = [
    d.overdueCount
      ? `<p style="margin:16px 0;padding:12px 14px;background:#fef2f2;color:#b91c1c;border-radius:10px;font-size:13px;font-weight:600">⚠️ You have ${d.overdueCount} overdue task${d.overdueCount > 1 ? "s" : ""}.</p>`
      : "",
    listSection("You're invited", d.lists.invitations),
    listSection("Due this week", d.lists.tasks),
    listSection("New projects for you", d.lists.projects),
    listSection("Campus updates", d.lists.announcements),
    d.adminStats
      ? statsSection("Your campus this week", [
          { label: "New students", value: d.adminStats.newStudents },
          { label: "New projects", value: d.adminStats.newProjectsCount },
          { label: "Open reports", value: d.adminStats.openReports },
          { label: "Awaiting approval", value: d.adminStats.pendingApprovals },
        ])
      : "",
  ].join("");

  const intro = d.summary.length ? `This week: ${esc(d.summary.join(", "))}.` : "Here's what's happening on campus this week.";

  await sendEmail({
    to: user.email,
    subject: d.summary.length ? `Your week: ${d.summary[0]}${d.summary.length > 1 ? " and more" : ""}` : `Your week at ${d.campus.name}`,
    html: layout({
      campus: d.campus,
      preheader: d.summary.join(" · "),
      heading: `Hi ${d.first}, here's your week`,
      intro,
      sections,
      cta: { url: appUrl("/dashboard"), label: d.unread ? `Open CampusConnect (${d.unread} unread)` : "Open CampusConnect" },
      unsubscribe,
      unsubscribeLabel: "Unsubscribe from weekly digests",
    }),
    text: [
      `Hi ${d.first}, here's your week.`,
      d.overdueCount ? `You have ${d.overdueCount} overdue task(s).` : "",
      plainList("You're invited", d.lists.invitations),
      plainList("Due this week", d.lists.tasks),
      plainList("New projects for you", d.lists.projects),
      plainList("Campus updates", d.lists.announcements),
      `Open CampusConnect: ${appUrl("/dashboard")}`,
      `Unsubscribe: ${unsubscribe}`,
    ].join("\n"),
    unsubscribe,
  });
  return true;
}

export async function runDigests(now = new Date(), { force = false } = {}) {
  if (!force && !digestDue(now)) return { skipped: "not-digest-time", sent: 0 };
  const threshold = new Date(now.getTime() - 6 * DAY);
  let sent = 0;
  let considered = 0;

  const cursor = User.find({
    campusId: { $ne: null },
    email: { $nin: ["", null] },
    isSuspended: false,
    "emailPrefs.digest": { $ne: false },
    $or: [{ lastDigestAt: null }, { lastDigestAt: { $lt: threshold } }],
  })
    .select("_id")
    .lean()
    .cursor();

  for await (const { _id } of cursor) {
    // Claim this user's digest for the week (exactly-once across instances)
    const user = await User.findOneAndUpdate(
      { _id, $or: [{ lastDigestAt: null }, { lastDigestAt: { $lt: threshold } }] },
      { $set: { lastDigestAt: now } },
      { new: true }
    ).lean();
    if (!user) continue;
    considered++;
    try {
      if (await sendDigest(user, now)) sent++;
    } catch (err) {
      console.error("digest failed for", String(_id), err.message);
    }
  }
  return { sent, considered };
}

// ── Scheduler ──────────────────────────────────────────────────────────────
let timers = [];

export function startScheduler() {
  if (process.env.DISABLE_JOBS === "true") {
    console.log("⏸  Background jobs disabled (DISABLE_JOBS=true)");
    return;
  }
  const safe = (name, fn) => async () => {
    try {
      const result = await fn();
      if (result && Object.values(result).some((v) => typeof v === "number" && v > 0)) {
        console.log(`🕒 ${name}:`, result);
      }
    } catch (err) {
      console.error(`Job ${name} failed:`, err.message);
    }
  };
  const reminders = safe("reminders", () => runReminders());
  const digests = safe("digests", () => runDigests());
  timers = [setInterval(reminders, 5 * 60_000), setInterval(digests, 30 * 60_000)];
  timers.forEach((t) => t.unref());
  setTimeout(reminders, 10_000).unref();
  console.log("🕒 Background jobs scheduled (reminders every 5 min, weekly digest check every 30 min)");
}

export function stopScheduler() {
  timers.forEach(clearInterval);
  timers = [];
}
