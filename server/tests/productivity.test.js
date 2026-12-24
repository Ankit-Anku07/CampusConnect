// Weekly digests, deadline/meeting reminders, @mentions and unsubscribe.
import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

process.env.ALLOW_INSECURE_TEST_AUTH = "true";
process.env.EMAIL_TRANSPORT = "memory";
process.env.APP_URL = "https://app.example.edu";
process.env.API_PUBLIC_URL = "https://api.example.edu";

import User from "../models/User.js";
import Project from "../models/Project.js";
import Task from "../models/Task.js";
import Milestone from "../models/Milestone.js";
import Meeting from "../models/Meeting.js";
import Notification from "../models/Notification.js";
import Announcement from "../models/Announcement.js";
import Campus from "../models/Campus.js";
import { createApp } from "../app.js";
import { outbox } from "../services/email.js";
import { runReminders, runDigests } from "../services/jobs.js";
import { zonedTimeToUtc } from "../services/time.js";
import { allowedMentions, mentionsToPlain } from "../services/mentions.js";

const jwt = (sub) =>
  `${Buffer.from('{"alg":"HS256"}').toString("base64")}.${Buffer.from(
    JSON.stringify({ sub, exp: Math.floor(Date.now() / 1000) + 3600 })
  ).toString("base64")}.sig`;
const auth = (sub) => ({ Authorization: `Bearer ${jwt(sub)}` });

let server, baseUrl, memoryServer, campus, lead, mate, outsider, project;

async function api(path, { method = "GET", headers = {}, body } = {}) {
  const res = await fetch(baseUrl + path, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

const H = 3600_000;

test.before(async () => {
  let uri = process.env.TEST_MONGODB_URI;
  if (!uri) {
    const { MongoMemoryServer } = await import("mongodb-memory-server");
    memoryServer = await MongoMemoryServer.create();
    uri = memoryServer.getUri("CampusConnectProductivity");
  }
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();

  campus = await Campus.create({ name: "Digest University", slug: "digest-u", emailDomains: ["digest.edu"] });
  lead = await User.create({ clerkId: "p_lead", name: "Lena Lead", email: "lena@digest.edu", campusId: campus._id, skills: ["React"], role: "campus_admin" });
  mate = await User.create({ clerkId: "p_mate", name: "Mo Mate", email: "mo@digest.edu", campusId: campus._id, skills: ["React", "Node.js"] });
  outsider = await User.create({ clerkId: "p_out", name: "Olly Outsider", email: "olly@digest.edu", campusId: campus._id, skills: ["React"] });

  project = await Project.create({
    title: "Smart Library",
    description: "Find books fast",
    category: "Web Development",
    requiredSkills: ["React"],
    teamSize: 4,
    deadline: new Date(Date.now() + 30 * 24 * H),
    creatorId: lead._id,
    members: [lead._id, mate._id],
    campusId: campus._id,
    approvalStatus: "approved",
  });

  const app = createApp({ verifyAuth: false, rateLimits: false });
  await new Promise((r) => {
    server = app.listen(0, () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      r();
    });
  });
});

test.after(async () => {
  await new Promise((r) => server.close(r));
  await mongoose.disconnect();
  if (memoryServer) await memoryServer.stop();
});

test("P1. Time zone conversion for meeting start", () => {
  assert.equal(zonedTimeToUtc("2026-07-01", "10:00", "Asia/Kolkata").toISOString(), "2026-07-01T04:30:00.000Z");
  assert.equal(zonedTimeToUtc("2026-07-01", "09:00", "America/New_York").toISOString(), "2026-07-01T13:00:00.000Z");
  assert.equal(zonedTimeToUtc("2026-01-15", "09:00", "America/New_York").toISOString(), "2026-01-15T14:00:00.000Z");
});

test("P2. Mention parsing only allows real teammates", () => {
  const text = `Hey @[Mo Mate](${mate._id}) and @[Olly](${outsider._id}) and @[Me](${lead._id})`;
  assert.deepEqual(allowedMentions(text, [lead._id, mate._id], lead._id), [String(mate._id)]);
  assert.equal(mentionsToPlain(text), "Hey @Mo Mate and @Olly and @Me");
});

test("P3. Task due-soon / overdue reminders are sent exactly once", async () => {
  outbox.length = 0;
  const now = new Date();
  const soon = await Task.create({ projectId: project._id, title: "Write API docs", creatorId: lead._id, assigneeId: mate._id, dueDate: new Date(now.getTime() + 5 * H) });
  const late = await Task.create({ projectId: project._id, title: "Fix login bug", creatorId: lead._id, assigneeId: mate._id, dueDate: new Date(now.getTime() - 2 * H) });
  const ancient = await Task.create({ projectId: project._id, title: "Old backlog", creatorId: lead._id, assigneeId: mate._id, dueDate: new Date(now.getTime() - 20 * 24 * H) });
  await Task.create({ projectId: project._id, title: "Done already", creatorId: lead._id, assigneeId: mate._id, status: "completed", dueDate: new Date(now.getTime() + 3 * H) });

  const first = await runReminders(now);
  assert.equal(first.taskDueSoon, 1);
  assert.equal(first.taskOverdue, 1, "old backlog items don't trigger overdue spam");

  const second = await runReminders(now);
  assert.equal(second.taskDueSoon + second.taskOverdue, 0, "reminders are idempotent");

  const notes = await Notification.find({ recipientId: mate._id, type: { $in: ["task_due_soon", "task_overdue"] } }).lean();
  assert.equal(notes.length, 2);
  const leadOverdue = await Notification.countDocuments({ recipientId: lead._id, type: "task_overdue" });
  assert.equal(leadOverdue, 1, "project lead hears about overdue tasks");

  const mails = outbox.filter((m) => m.to === "mo@digest.edu");
  assert.equal(mails.length, 2);
  assert.match(mails.map((m) => m.subject).join(" | "), /Write API docs/);
  assert.match(mails[0].html, /unsubscribe\?token=[a-f0-9]{48}&amp;type=reminders/);
  assert.match(mails[0].headers["List-Unsubscribe"], /^<https:\/\/api\.example\.edu\/api\/public\/unsubscribe\?token=/);

  // Moving the deadline re-arms the reminder
  const moved = await api(`/api/tasks/${soon._id}`, {
    method: "PUT",
    headers: auth("p_lead"),
    body: { dueDate: new Date(now.getTime() + 10 * H).toISOString() },
  });
  assert.equal(moved.status, 200);
  const third = await runReminders(new Date());
  assert.equal(third.taskDueSoon, 1);

  await Task.deleteMany({ _id: { $in: [soon._id, late._id, ancient._id] } });
});

test("P4. Milestone and meeting reminders", async () => {
  outbox.length = 0;
  const now = new Date();
  await Milestone.create({ projectId: project._id, title: "MVP demo", dueDate: new Date(now.getTime() + 12 * H) });

  // Schedule a meeting 30 minutes from now through the API, in IST
  const start = new Date(now.getTime() + 30 * 60_000);
  const ist = new Date(start.getTime() + 5.5 * H);
  const date = ist.toISOString().slice(0, 10);
  const time = ist.toISOString().slice(11, 16);
  const created = await api(`/api/meetings/project/${project._id}`, {
    method: "POST",
    headers: auth("p_lead"),
    body: { title: "Standup", date, startTime: time, duration: 15, timeZone: "Asia/Kolkata", meetUrl: "https://meet.example.com/abc" },
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const meeting = await Meeting.findById(created.data.meeting._id).lean();
  assert.ok(Math.abs(new Date(meeting.startsAt) - start) < 60_000, "startsAt honours the time zone");

  const r = await runReminders(new Date());
  assert.equal(r.milestoneDue, 1);
  assert.equal(r.meetingSoon, 1);
  assert.equal(await Notification.countDocuments({ type: "meeting_reminder" }), 2, "every member is reminded");
  assert.equal(await Notification.countDocuments({ type: "milestone_due", recipientId: lead._id }), 1, "falls back to the lead");
  const meetingMail = outbox.find((m) => /Standup/.test(m.subject));
  assert.ok(meetingMail);
  assert.match(meetingMail.html, /meet\.example\.com/);

  assert.equal((await runReminders(new Date())).meetingSoon, 0);
});

test("P5. @mentions in team chat and task comments", async () => {
  outbox.length = 0;
  const conv = await api(`/api/conversations/project/${project._id}`, { headers: auth("p_lead") });
  assert.equal(conv.status, 200, JSON.stringify(conv.data));
  const convId = conv.data.conversation._id;

  const sent = await api(`/api/conversations/${convId}/messages`, {
    method: "POST",
    headers: auth("p_lead"),
    body: { text: `@[Mo Mate](${mate._id}) can you review? cc @[Olly](${outsider._id})` },
  });
  assert.equal(sent.status, 201, JSON.stringify(sent.data));
  assert.deepEqual(sent.data.message.mentions.map(String), [String(mate._id)], "non-members can't be mentioned");

  const mention = await Notification.findOne({ recipientId: mate._id, type: "mention" }).lean();
  assert.ok(mention);
  assert.match(mention.message, /@Mo Mate can you review/);
  assert.equal(await Notification.countDocuments({ recipientId: outsider._id }), 0);
  assert.equal(await Notification.countDocuments({ recipientId: mate._id, type: "new_message" }), 0, "no duplicate ping");
  const mail = outbox.find((m) => m.to === "mo@digest.edu");
  assert.ok(mail, "away users get an email");
  assert.match(mail.subject, /Lena Lead mentioned you/);

  // Mo is now active -> in-app only, no email
  await api("/api/projects", { headers: auth("p_mate") });
  outbox.length = 0;
  const task = await Task.create({ projectId: project._id, title: "Design DB", creatorId: lead._id });
  const comment = await api(`/api/tasks/${task._id}/comments`, {
    method: "POST",
    headers: auth("p_lead"),
    body: { text: `@[Mo Mate](${mate._id}) please take this` },
  });
  assert.ok([200, 201].includes(comment.status), JSON.stringify(comment.data));
  assert.equal(await Notification.countDocuments({ recipientId: mate._id, type: "mention" }), 2);
  assert.equal(outbox.length, 0, "active users aren't emailed");
});

test("P6. Weekly digest content, admin stats, once per week", async () => {
  outbox.length = 0;
  await Announcement.create({ campusId: campus._id, title: "Hackathon this Friday", body: "Register by Thursday", authorId: lead._id });
  await Project.create({
    title: "Campus Food Finder",
    description: "Find food",
    category: "Mobile Apps",
    requiredSkills: ["React"],
    teamSize: 3,
    deadline: new Date(Date.now() + 20 * 24 * H),
    creatorId: outsider._id,
    members: [outsider._id],
    campusId: campus._id,
    approvalStatus: "approved",
  });
  await Task.create({ projectId: project._id, title: "Ship search", creatorId: lead._id, assigneeId: mate._id, dueDate: new Date(Date.now() + 3 * 24 * H) });

  const notDue = await runDigests(new Date("2026-06-03T10:00:00Z")); // a Wednesday
  assert.equal(notDue.skipped, "not-digest-time");

  const monday = new Date();
  const res = await runDigests(monday, { force: true });
  assert.ok(res.sent >= 2, JSON.stringify(res));

  const moMail = outbox.find((m) => m.to === "mo@digest.edu");
  assert.ok(moMail);
  assert.match(moMail.html, /Ship search/);
  assert.match(moMail.html, /Campus Food Finder/, "matching new projects are suggested");
  assert.match(moMail.html, /Hackathon this Friday/);
  assert.match(moMail.html, /type=digest/);

  const adminMail = outbox.find((m) => m.to === "lena@digest.edu");
  assert.match(adminMail.html, /Your campus this week/);

  outbox.length = 0;
  const again = await runDigests(monday, { force: true });
  assert.equal(again.sent, 0, "a user gets at most one digest per week");
});

test("P7. One-click unsubscribe and email preferences", async () => {
  const user = await User.findById(mate._id).lean();
  assert.match(user.emailToken, /^[a-f0-9]{48}$/);

  const me = await api("/api/users/me", { headers: auth("p_mate") });
  assert.equal(me.data.user.emailToken, undefined, "token is never exposed via the API");
  assert.equal(me.data.user.emailPrefs.digest, true);

  const bad = await api("/api/public/email-preferences?token=nope");
  assert.equal(bad.status, 404);

  const prefs = await api(`/api/public/email-preferences?token=${user.emailToken}`);
  assert.equal(prefs.status, 200);
  assert.equal(prefs.data.name, "Mo");

  const off = await api("/api/public/unsubscribe", { method: "POST", body: { token: user.emailToken, type: "digest" } });
  assert.equal(off.status, 200);
  assert.equal(off.data.emailPrefs.digest, false);
  assert.equal(off.data.emailPrefs.reminders, true);

  // Mail-client one-click (RFC 8058): form POST to the URL with the token in the query
  const oneClick = await fetch(`${baseUrl}/api/public/unsubscribe?token=${user.emailToken}&type=mentions`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "List-Unsubscribe=One-Click",
  });
  assert.equal(oneClick.status, 200);

  // Settings page can turn them back on
  const back = await api("/api/users/profile", { method: "PUT", headers: auth("p_mate"), body: { emailPrefs: { digest: true } } });
  assert.equal(back.status, 200, JSON.stringify(back.data));
  assert.equal(back.data.user.emailPrefs.digest, true);
  assert.equal(back.data.user.emailPrefs.mentions, false);
  assert.equal(back.data.user.emailToken, undefined);

  // Opted-out users are skipped by reminders
  outbox.length = 0;
  await User.updateOne({ _id: mate._id }, { "emailPrefs.reminders": false });
  await Task.create({ projectId: project._id, title: "Quiet task", creatorId: lead._id, assigneeId: mate._id, dueDate: new Date(Date.now() + 2 * H) });
  await runReminders(new Date());
  assert.equal(outbox.filter((m) => m.to === "mo@digest.edu").length, 0);
  assert.equal(await Notification.countDocuments({ recipientId: mate._id, type: "task_due_soon", message: /Quiet task/ }), 1, "still notified in-app");
});
