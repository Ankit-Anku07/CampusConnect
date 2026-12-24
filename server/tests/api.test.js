import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

// Tests sign requests with unsigned mock JWTs. This flag enables the
// decode-only auth path, which is always refused when NODE_ENV=production.
process.env.ALLOW_INSECURE_TEST_AUTH = "true";

// Models
import User from "../models/User.js";
import Project from "../models/Project.js";
import JoinRequest from "../models/JoinRequest.js";
import Task from "../models/Task.js";
import Milestone from "../models/Milestone.js";
import Resource from "../models/Resource.js";
import Activity from "../models/Activity.js";
import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";
import Notification from "../models/Notification.js";
import Meeting from "../models/Meeting.js";

import Campus from "../models/Campus.js";

// The real app wiring (tenant middleware, routes) — only Clerk verification
// and rate limits are switched off for tests.
import { createApp } from "../app.js";

function createJwt(sub) {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64");
  const payload = Buffer.from(JSON.stringify({ sub, exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64");
  return `${header}.${payload}.mock_sig`;
}

const ALICE_TOKEN = createJwt("clerk_test_alice_123");
const BOB_TOKEN = createJwt("clerk_test_bob_456");
const CHARLIE_TOKEN = createJwt("clerk_test_charlie_789");

let server;
let baseUrl;
let memoryServer = null;
let testCampus = null;

async function request(path, options = {}) {
  const url = `${baseUrl}${path}`;
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };
  const res = await fetch(url, {
    method: options.method || "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, data };
}

test.before(async () => {
  // Use TEST_MONGODB_URI when provided; otherwise start a throwaway in-memory
  // MongoDB so the suite runs anywhere and never touches a real database.
  let mongoUri = process.env.TEST_MONGODB_URI;
  if (!mongoUri) {
    const { MongoMemoryServer } = await import("mongodb-memory-server");
    memoryServer = await MongoMemoryServer.create();
    mongoUri = memoryServer.getUri("CampusConnectTest");
  }
  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(mongoUri);
  }

  await mongoose.connection.dropDatabase();

  // Test campus: open enrollment so the mock users (no email) are placed in it
  testCampus = await Campus.create({
    name: "Test University",
    slug: "test-university",
    emailDomains: ["test.edu"],
    openEnrollment: true,
  });

  const app = createApp({ verifyAuth: false, rateLimits: false });

  await new Promise((resolve) => {
    server = app.listen(0, () => {
      const port = server.address().port;
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  // Clean up test data created with clerk_test_ prefix
  const testUsers = await User.find({ clerkId: /^clerk_test_/ }).select("_id");
  const testUserIds = testUsers.map((u) => u._id);
  if (testUserIds.length > 0) {
    const testProjects = await Project.find({ creatorId: { $in: testUserIds } }).select("_id");
    const testProjIds = testProjects.map((p) => p._id);

    await Promise.all([
      User.deleteMany({ _id: { $in: testUserIds } }),
      Project.deleteMany({ _id: { $in: testProjIds } }),
      JoinRequest.deleteMany({ $or: [{ studentId: { $in: testUserIds } }, { projectId: { $in: testProjIds } }] }),
      Task.deleteMany({ projectId: { $in: testProjIds } }),
      Milestone.deleteMany({ projectId: { $in: testProjIds } }),
      Resource.deleteMany({ projectId: { $in: testProjIds } }),
      Meeting.deleteMany({ projectId: { $in: testProjIds } }),
      Activity.deleteMany({ projectId: { $in: testProjIds } }),
      Conversation.deleteMany({ $or: [{ projectId: { $in: testProjIds } }, { participants: { $in: testUserIds } }] }),
      Notification.deleteMany({ recipientId: { $in: testUserIds } }),
    ]);
  }
  await mongoose.disconnect();
  if (memoryServer) await memoryServer.stop();
});

let projectId = null;
let taskId = null;
let milestoneId = null;
let resourceId = null;
let conversationId = null;
let messageId = null;
let meetingId = null;

test("1. User Profiles & Directory Search", async () => {
  // Alice updates profile
  const aliceRes = await request("/api/users/profile", {
    method: "PUT",
    headers: { Authorization: `Bearer ${ALICE_TOKEN}` },
    body: {
      name: "Alice Engineer",
      college: "Campus Tech",
      branch: "Computer Science",
      skills: ["React", "Node.js", "MongoDB"],
      experienceLevel: "Advanced",
      preferredCategories: ["Web Development"],
    },
  });
  assert.equal(aliceRes.status, 200);
  assert.equal(aliceRes.data.user.name, "Alice Engineer");
  assert.equal(aliceRes.data.user.experienceLevel, "Advanced");

  // Bob updates profile
  const bobRes = await request("/api/users/profile", {
    method: "PUT",
    headers: { Authorization: `Bearer ${BOB_TOKEN}` },
    body: {
      name: "Bob Developer",
      college: "Campus Tech",
      branch: "Information Technology",
      skills: ["React"],
      experienceLevel: "Intermediate",
      preferredCategories: ["Web Development"],
    },
  });
  assert.equal(bobRes.status, 200);
  assert.equal(bobRes.data.user.name, "Bob Developer");

  // Search users
  const searchRes = await request("/api/users/search?q=Bob", {
    headers: { Authorization: `Bearer ${ALICE_TOKEN}` },
  });
  assert.equal(searchRes.status, 200);
  assert.ok(searchRes.data.users.some((u) => u.name === "Bob Developer"));
});

test("2. Project Creation & Skill-Based Recommendations", async () => {
  const future = new Date();
  future.setDate(future.getDate() + 30);

  const createRes = await request("/api/projects", {
    method: "POST",
    headers: { Authorization: `Bearer ${ALICE_TOKEN}` },
    body: {
      title: "Campus Study Collaboration",
      description: "Building an open student platform",
      category: "Web Development",
      requiredSkills: ["React", "Node.js", "MongoDB"],
      teamSize: 3,
      deadline: future.toISOString(),
      whatsappNumber: "+1234567890",
    },
  });
  assert.equal(createRes.status, 201);
  assert.ok(createRes.data.project._id);
  projectId = createRes.data.project._id;

  // Bob checks recommendations
  const recRes = await request("/api/projects/recommendations", {
    headers: { Authorization: `Bearer ${BOB_TOKEN}` },
  });
  assert.equal(recRes.status, 200);
  const rec = recRes.data.recommendations.find((r) => r.project._id === projectId);
  assert.ok(rec, "Project should be recommended to Bob");
  assert.ok(rec.matchScore > 0, "Match score should be calculated");
  assert.ok(rec.matchedSkills.includes("React"));
  assert.ok(rec.missingSkills.includes("Node.js"));
  assert.ok(rec.reason.length > 0);
});

test("3. Join Request, Notification, and Approval Workflow", async () => {
  // Bob requests to join Alice's project
  const joinRes = await request(`/api/projects/${projectId}/join`, {
    method: "POST",
    headers: { Authorization: `Bearer ${BOB_TOKEN}` },
  });
  assert.equal(joinRes.status, 201);
  const requestId = joinRes.data.joinRequest._id;

  // Alice sees notification
  const notifRes = await request("/api/users/me/notifications", {
    headers: { Authorization: `Bearer ${ALICE_TOKEN}` },
  });
  assert.equal(notifRes.status, 200);
  assert.ok(notifRes.data.notifications.some((n) => n._id === requestId));

  // Alice accepts Bob
  const acceptRes = await request(`/api/join-requests/${requestId}/accept`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${ALICE_TOKEN}` },
  });
  assert.equal(acceptRes.status, 200);
  assert.equal(acceptRes.data.joinRequest.status, "accepted");

  // Verify Bob received notification
  const bobNotifs = await request("/api/notifications", {
    headers: { Authorization: `Bearer ${BOB_TOKEN}` },
  });
  assert.equal(bobNotifs.status, 200);
  assert.ok(bobNotifs.data.notifications.some((n) => n.type === "join_request_accepted"));
});

test("4. Project Workspace & Security Authorization Guards", async () => {
  // Charlie (non-member) tries to view workspace -> 403 Forbidden
  const forbiddenRes = await request(`/api/projects/${projectId}/workspace`, {
    headers: { Authorization: `Bearer ${CHARLIE_TOKEN}` },
  });
  assert.equal(forbiddenRes.status, 403);

  // Bob (accepted member) views workspace -> 200 OK
  const bobWs = await request(`/api/projects/${projectId}/workspace`, {
    headers: { Authorization: `Bearer ${BOB_TOKEN}` },
  });
  assert.equal(bobWs.status, 200);
  assert.equal(bobWs.data.isMember, true);
  assert.equal(bobWs.data.project.members.length, 2);
});

test("5. Task Management (Kanban, Assignment, Comments)", async () => {
  // Charlie (non-member) cannot create task in project -> 403
  const badTask = await request(`/api/tasks/project/${projectId}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${CHARLIE_TOKEN}` },
    body: { title: "Hacked task" },
  });
  assert.equal(badTask.status, 403);

  // Alice creates task assigned to Bob
  const bobUser = await User.findOne({ clerkId: "clerk_test_bob_456" });
  const taskRes = await request(`/api/tasks/project/${projectId}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${ALICE_TOKEN}` },
    body: {
      title: "Develop frontend views",
      description: "Implement responsive layouts",
      status: "todo",
      priority: "high",
      assigneeId: bobUser._id.toString(),
      dueDate: new Date(Date.now() + 86400000).toISOString(),
    },
  });
  assert.equal(taskRes.status, 201);
  assert.ok(taskRes.data.task._id);
  taskId = taskRes.data.task._id;

  // Bob checks My Tasks
  const myTasksRes = await request("/api/tasks/my-tasks", {
    headers: { Authorization: `Bearer ${BOB_TOKEN}` },
  });
  assert.equal(myTasksRes.status, 200);
  assert.ok(myTasksRes.data.tasks.some((t) => t._id === taskId));

  // Bob moves task to in_progress
  const moveRes = await request(`/api/tasks/${taskId}`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${BOB_TOKEN}` },
    body: { status: "in_progress" },
  });
  assert.equal(moveRes.status, 200);
  assert.equal(moveRes.data.task.status, "in_progress");

  // Bob adds comment
  const commentRes = await request(`/api/tasks/${taskId}/comments`, {
    method: "POST",
    headers: { Authorization: `Bearer ${BOB_TOKEN}` },
    body: { text: "Starting work on this today!" },
  });
  assert.equal(commentRes.status, 201);
  assert.equal(commentRes.data.comment.text, "Starting work on this today!");

  // Bob completes task
  const completeRes = await request(`/api/tasks/${taskId}`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${BOB_TOKEN}` },
    body: { status: "completed" },
  });
  assert.equal(completeRes.status, 200);
  assert.equal(completeRes.data.task.status, "completed");
});

test("6. Milestones Management", async () => {
  const milestoneRes = await request(`/api/milestones/project/${projectId}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${ALICE_TOKEN}` },
    body: {
      title: "Sprint 1 Review",
      description: "Demonstrate prototype features",
      dueDate: new Date(Date.now() + 7 * 86400000).toISOString(),
    },
  });
  assert.equal(milestoneRes.status, 201);
  milestoneId = milestoneRes.data.milestone._id;

  // Mark milestone completed
  const doneRes = await request(`/api/milestones/${milestoneId}`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${ALICE_TOKEN}` },
    body: { status: "completed" },
  });
  assert.equal(doneRes.status, 200);
  assert.equal(doneRes.data.milestone.status, "completed");
});

test("7. Resource Library & Validation", async () => {
  // Invalid URL rejected
  const badRes = await request(`/api/resources/project/${projectId}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${ALICE_TOKEN}` },
    body: { title: "Bad link", url: "not-a-valid-url" },
  });
  assert.equal(badRes.status, 400);

  // Valid resource added
  const goodRes = await request(`/api/resources/project/${projectId}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${ALICE_TOKEN}` },
    body: {
      title: "Main GitHub Repository",
      url: "https://github.com/example/campusconnect",
      type: "github",
      description: "Source code repository",
    },
  });
  assert.equal(goodRes.status, 201);
  resourceId = goodRes.data.resource._id;

  // Fetch resources
  const listRes = await request(`/api/resources/project/${projectId}`, {
    headers: { Authorization: `Bearer ${BOB_TOKEN}` },
  });
  assert.equal(listRes.status, 200);
  assert.ok(listRes.data.resources.some((r) => r._id === resourceId));

  // Charlie (non-member) cannot delete Alice's resource -> 403
  const badDelete = await request(`/api/resources/${resourceId}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${CHARLIE_TOKEN}` },
  });
  assert.equal(badDelete.status, 403);

  // Alice (creator) deletes resource -> 200
  const deleteRes = await request(`/api/resources/${resourceId}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${ALICE_TOKEN}` },
  });
  assert.equal(deleteRes.status, 200);

  // Deleting already deleted resource -> 404
  const deleteAgain = await request(`/api/resources/${resourceId}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${ALICE_TOKEN}` },
  });
  assert.equal(deleteAgain.status, 404);

  // Verify resource list is now empty of that item
  const afterDeleteList = await request(`/api/resources/project/${projectId}`, {
    headers: { Authorization: `Bearer ${BOB_TOKEN}` },
  });
  assert.equal(afterDeleteList.status, 200);
  assert.ok(!afterDeleteList.data.resources.some((r) => r._id === resourceId));
});

test("8. Real-time Team Chat & Direct Messaging", async () => {
  // Charlie cannot access project chat -> 403
  const badChat = await request(`/api/conversations/project/${projectId}`, {
    headers: { Authorization: `Bearer ${CHARLIE_TOKEN}` },
  });
  assert.equal(badChat.status, 403);

  // Alice gets project conversation
  const convRes = await request(`/api/conversations/project/${projectId}`, {
    headers: { Authorization: `Bearer ${ALICE_TOKEN}` },
  });
  assert.equal(convRes.status, 200);
  conversationId = convRes.data.conversation._id;

  // Alice posts message
  const msgRes = await request(`/api/conversations/${conversationId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${ALICE_TOKEN}` },
    body: { text: "Welcome to the team chat!" },
  });
  assert.equal(msgRes.status, 201);
  messageId = msgRes.data.message._id;

  // Bob reads messages
  const getMsgs = await request(`/api/conversations/${conversationId}/messages`, {
    headers: { Authorization: `Bearer ${BOB_TOKEN}` },
  });
  assert.equal(getMsgs.status, 200);
  assert.ok(getMsgs.data.messages.some((m) => m._id === messageId));

  // Alice edits message
  const editRes = await request(`/api/conversations/messages/${messageId}`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${ALICE_TOKEN}` },
    body: { text: "Welcome to the project team, everyone!" },
  });
  assert.equal(editRes.status, 200);
  assert.equal(editRes.data.message.isEdited, true);

  // Bob cannot delete Alice's message -> 403
  const badDelete = await request(`/api/conversations/messages/${messageId}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${BOB_TOKEN}` },
  });
  assert.equal(badDelete.status, 403);

  // 1-to-1 Direct Messaging
  const bobUser = await User.findOne({ clerkId: "clerk_test_bob_456" });
  const dmRes = await request("/api/conversations/direct", {
    method: "POST",
    headers: { Authorization: `Bearer ${ALICE_TOKEN}` },
    body: { recipientId: bobUser._id.toString() },
  });
  assert.equal(dmRes.status, 200);
  assert.equal(dmRes.data.conversation.type, "direct");
});

test("9. Project Analytics Calculations", async () => {
  const analyticsRes = await request(`/api/analytics/project/${projectId}`, {
    headers: { Authorization: `Bearer ${BOB_TOKEN}` },
  });
  assert.equal(analyticsRes.status, 200);
  assert.equal(analyticsRes.data.summary.totalTasks, 1);
  assert.equal(analyticsRes.data.summary.completedTasks, 1);
  assert.equal(analyticsRes.data.summary.progressPercentage, 100);
  assert.ok(analyticsRes.data.memberContributions.length >= 2);
});

test("10. Notification Center & Read Status", async () => {
  const notifsRes = await request("/api/notifications", {
    headers: { Authorization: `Bearer ${BOB_TOKEN}` },
  });
  assert.equal(notifsRes.status, 200);

  // Mark all read
  const readAllRes = await request("/api/notifications/read-all", {
    method: "PUT",
    headers: { Authorization: `Bearer ${BOB_TOKEN}` },
  });
  assert.equal(readAllRes.status, 200);

  const afterRead = await request("/api/notifications", {
    headers: { Authorization: `Bearer ${BOB_TOKEN}` },
  });
  assert.equal(afterRead.data.unreadCount, 0);
});

test("11. Google Meet Scheduling & Standup Coordination", async () => {
  // Charlie (non-member) cannot view project meetings -> 403
  const badList = await request(`/api/meetings/project/${projectId}`, {
    headers: { Authorization: `Bearer ${CHARLIE_TOKEN}` },
  });
  assert.equal(badList.status, 403);

  // Charlie (non-member) cannot schedule a meeting -> 403
  const badCreate = await request(`/api/meetings/project/${projectId}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${CHARLIE_TOKEN}` },
    body: {
      title: "Hacked sync",
      date: new Date().toISOString(),
      startTime: "10:00",
      meetUrl: "https://meet.google.com/xyz-hack-bad",
    },
  });
  assert.equal(badCreate.status, 403);

  // Alice tries invalid URL -> 400
  const invalidUrlRes = await request(`/api/meetings/project/${projectId}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${ALICE_TOKEN}` },
    body: {
      title: "Sprint Standup",
      date: new Date().toISOString(),
      startTime: "16:00",
      meetUrl: "not-a-google-meet-link",
    },
  });
  assert.equal(invalidUrlRes.status, 400);

  // Alice schedules valid Google Meet session
  const meetRes = await request(`/api/meetings/project/${projectId}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${ALICE_TOKEN}` },
    body: {
      title: "Sprint 1 Architecture Review",
      description: "Review backend schemas and socket event map",
      date: new Date().toISOString(),
      startTime: "16:30",
      duration: 45,
      meetUrl: "https://meet.google.com/abc-defg-hij",
      isManualLink: true,
    },
  });
  assert.equal(meetRes.status, 201);
  assert.ok(meetRes.data.meeting._id);
  meetingId = meetRes.data.meeting._id;
  assert.equal(meetRes.data.meeting.status, "scheduled");
  assert.equal(meetRes.data.meeting.meetUrl, "https://meet.google.com/abc-defg-hij");

  // Bob (team member) retrieves project meetings
  const memberList = await request(`/api/meetings/project/${projectId}`, {
    headers: { Authorization: `Bearer ${BOB_TOKEN}` },
  });
  assert.equal(memberList.status, 200);
  assert.ok(memberList.data.meetings.some((m) => m._id === meetingId));

  // Workspace endpoint returns meetings list
  const wsRes = await request(`/api/projects/${projectId}/workspace`, {
    headers: { Authorization: `Bearer ${BOB_TOKEN}` },
  });
  assert.equal(wsRes.status, 200);
  assert.ok(Array.isArray(wsRes.data.meetings));
  assert.ok(wsRes.data.meetings.some((m) => m._id === meetingId));

  // Alice cancels meeting
  const cancelRes = await request(`/api/meetings/${meetingId}/cancel`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${ALICE_TOKEN}` },
  });
  assert.equal(cancelRes.status, 200);
  assert.equal(cancelRes.data.meeting.status, "cancelled");

  // Charlie cannot delete meeting -> 403
  const badDelete = await request(`/api/meetings/${meetingId}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${CHARLIE_TOKEN}` },
  });
  assert.equal(badDelete.status, 403);

  // Alice deletes meeting -> 200
  const deleteRes = await request(`/api/meetings/${meetingId}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${ALICE_TOKEN}` },
  });
  assert.equal(deleteRes.status, 200);

  // Deleting again -> 404
  const deleteAgain = await request(`/api/meetings/${meetingId}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${ALICE_TOKEN}` },
  });
  assert.equal(deleteAgain.status, 404);
});

test("12. Project Conversation Idempotency & Member Access Boundary", async () => {
  // Alice calls get project conversation multiple times -> returns same conversationId
  const conv1 = await request(`/api/conversations/project/${projectId}`, {
    headers: { Authorization: `Bearer ${ALICE_TOKEN}` },
  });
  assert.equal(conv1.status, 200);

  const conv2 = await request(`/api/conversations/project/${projectId}`, {
    headers: { Authorization: `Bearer ${ALICE_TOKEN}` },
  });
  assert.equal(conv2.status, 200);
  assert.equal(conv1.data.conversation._id, conv2.data.conversation._id);

  // Non-member Charlie cannot read messages from project conversation
  const badMsgs = await request(`/api/conversations/${conv1.data.conversation._id}/messages`, {
    headers: { Authorization: `Bearer ${CHARLIE_TOKEN}` },
  });
  assert.equal(badMsgs.status, 403);

  // Non-member Charlie cannot post messages to project conversation
  const badPost = await request(`/api/conversations/${conv1.data.conversation._id}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${CHARLIE_TOKEN}` },
    body: { text: "Intruder message" },
  });
  assert.equal(badPost.status, 403);
});

// ─────────────────────────────────────────────────────────────────────────────
// Regression tests for the security & logic fixes
// ─────────────────────────────────────────────────────────────────────────────

test("13. Forged (unsigned) tokens are rejected outside test mode", async () => {
  const { resolveUserId, verifySessionToken } = await import("../middleware/requireDbUser.js");
  const fakeReq = { headers: { authorization: `Bearer ${ALICE_TOKEN}` } };

  process.env.ALLOW_INSECURE_TEST_AUTH = "false";
  try {
    assert.equal(resolveUserId(fakeReq), null, "unsigned JWT must not authenticate");
    await assert.rejects(() => verifySessionToken(ALICE_TOKEN), "socket auth must verify the signature");
  } finally {
    process.env.ALLOW_INSECURE_TEST_AUTH = "true";
  }

  // Even with the flag on, production must never accept decode-only auth
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    assert.equal(resolveUserId(fakeReq), null);
  } finally {
    process.env.NODE_ENV = prevEnv;
  }
});

test("14. javascript: URLs are rejected (stored XSS)", async () => {
  const profile = await request("/api/users/profile", {
    method: "PUT",
    headers: { Authorization: `Bearer ${CHARLIE_TOKEN}` },
    body: { github: "javascript:alert(document.cookie)" },
  });
  assert.equal(profile.status, 400);

  const okProfile = await request("/api/users/profile", {
    method: "PUT",
    headers: { Authorization: `Bearer ${CHARLIE_TOKEN}` },
    body: { github: "https://github.com/charlie" },
  });
  assert.equal(okProfile.status, 200);

  const resource = await request(`/api/resources/project/${projectId}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${ALICE_TOKEN}` },
    body: { title: "Evil", url: "javascript:alert(1)", type: "docs" },
  });
  assert.equal(resource.status, 400);
});

test("15. Search input is regex-escaped and bad ids return 400", async () => {
  const search = await request(`/api/projects?q=${encodeURIComponent("(((a+)+)+$")}`, {
    headers: { Authorization: `Bearer ${BOB_TOKEN}` },
  });
  assert.equal(search.status, 200);

  const userSearch = await request(`/api/users/search?q=${encodeURIComponent("[unclosed")}`, {
    headers: { Authorization: `Bearer ${BOB_TOKEN}` },
  });
  assert.equal(userSearch.status, 200);

  const badId = await request("/api/projects/not-an-id", {
    headers: { Authorization: `Bearer ${BOB_TOKEN}` },
  });
  assert.equal(badId.status, 400);
});

test("16. replyTo cannot reference a message from another conversation", async () => {
  const dm = await request("/api/conversations/direct", {
    method: "POST",
    headers: { Authorization: `Bearer ${CHARLIE_TOKEN}` },
    body: { recipientId: (await User.findOne({ clerkId: "clerk_test_alice_123" }))._id.toString() },
  });
  assert.equal(dm.status, 200);

  const leak = await request(`/api/conversations/${dm.data.conversation._id}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${CHARLIE_TOKEN}` },
    body: { text: "hi", replyTo: messageId }, // messageId lives in Alice's project chat
  });
  assert.equal(leak.status, 400);

  const markRead = await request(`/api/conversations/${conversationId}/read`, {
    method: "POST",
    headers: { Authorization: `Bearer ${CHARLIE_TOKEN}` },
  });
  assert.equal(markRead.status, 403);
});

test("17. Offline members count toward capacity, and members can leave", async () => {
  const future = new Date();
  future.setDate(future.getDate() + 30);

  // Team of 3: Alice + 1 offline member => exactly 1 open spot
  const create = await request("/api/projects", {
    method: "POST",
    headers: { Authorization: `Bearer ${ALICE_TOKEN}` },
    body: {
      title: "Capacity Check",
      description: "Offline members must count",
      category: "Web Development",
      requiredSkills: [],
      teamSize: 3,
      existingMembersCount: 1,
      deadline: future.toISOString(),
    },
  });
  assert.equal(create.status, 201);
  const pid = create.data.project._id;

  const bobJoin = await request(`/api/projects/${pid}/join`, {
    method: "POST",
    headers: { Authorization: `Bearer ${BOB_TOKEN}` },
  });
  const charlieJoin = await request(`/api/projects/${pid}/join`, {
    method: "POST",
    headers: { Authorization: `Bearer ${CHARLIE_TOKEN}` },
  });
  assert.equal(bobJoin.status, 201);
  assert.equal(charlieJoin.status, 201);

  const acceptBob = await request(`/api/join-requests/${bobJoin.data.joinRequest._id}/accept`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${ALICE_TOKEN}` },
  });
  assert.equal(acceptBob.status, 200);
  assert.equal(acceptBob.data.project.isOpen, false, "team is full: 1 offline + Alice + Bob");

  // Previously this succeeded and overfilled the team (4/3)
  const acceptCharlie = await request(`/api/join-requests/${charlieJoin.data.joinRequest._id}/accept`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${ALICE_TOKEN}` },
  });
  assert.notEqual(acceptCharlie.status, 200);
  const stored = await Project.findById(pid).lean();
  assert.equal(stored.members.length, 2);

  // Previously "leave" hit the owner-only remove-member route and returned 403
  const leave = await request(`/api/projects/${pid}/members/me`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${BOB_TOKEN}` },
  });
  assert.equal(leave.status, 200);
  const afterLeave = await Project.findById(pid).lean();
  assert.equal(afterLeave.members.length, 1);
  assert.equal(afterLeave.isOpen, true);
});

// ─────────────────────────────────────────────────────────────────────────────
// Multi-campus platform: tenancy, admin console, invitations, moderation
// ─────────────────────────────────────────────────────────────────────────────

const DAVE_TOKEN = createJwt("clerk_test_dave_other");   // other campus
const ERIN_TOKEN = createJwt("clerk_test_erin_nocampus"); // college not onboarded
const BOSS_TOKEN = createJwt("clerk_test_boss_platform"); // platform owner
const auth = (t) => ({ Authorization: `Bearer ${t}` });
const futureDate = () => new Date(Date.now() + 30 * 864e5).toISOString();
let otherCampus = null;

test("18. Users are placed into campuses by email domain; campuses are isolated", async () => {
  otherCampus = await Campus.create({ name: "Other College", slug: "other-college", emailDomains: ["other.edu"] });
  await User.create({ clerkId: "clerk_test_dave_other", name: "Dave", email: "dave@cs.other.edu" });
  await User.create({ clerkId: "clerk_test_erin_nocampus", name: "Erin", email: "erin@unknown-college.ac.in" });

  // Sub-domain email lands in the matching campus
  const daveCampus = await request("/api/campus/current", { headers: auth(DAVE_TOKEN) });
  assert.equal(daveCampus.status, 200);
  assert.equal(daveCampus.data.campus.slug, "other-college");

  // Close open enrollment to simulate a real deployment, then an unknown college has no campus
  await Campus.updateOne({ _id: testCampus._id }, { openEnrollment: false });
  const { invalidateCampus } = await import("../services/campus.js");
  invalidateCampus(testCampus._id);

  const erin = await request("/api/campus/current", { headers: auth(ERIN_TOKEN) });
  assert.equal(erin.status, 200);
  assert.equal(erin.data.status, "NO_CAMPUS");
  assert.equal(erin.data.campus, null);

  const erinProjects = await request("/api/projects", { headers: auth(ERIN_TOKEN) });
  assert.equal(erinProjects.status, 403);
  assert.equal(erinProjects.data.code, "NO_CAMPUS");

  // Erin can ask for her college to be onboarded
  const reqRes = await request("/api/campus/requests", {
    method: "POST",
    headers: auth(ERIN_TOKEN),
    body: { collegeName: "Unknown College", role: "student", estimatedStudents: 800 },
  });
  assert.equal(reqRes.status, 201);
  assert.equal(reqRes.data.request.emailDomain, "unknown-college.ac.in");

  // Dave (other campus) can't see or join Test University's project
  const list = await request("/api/projects", { headers: auth(DAVE_TOKEN) });
  assert.equal(list.status, 200);
  assert.ok(!list.data.projects.some((p) => p._id === projectId));

  const peek = await request(`/api/projects/${projectId}`, { headers: auth(DAVE_TOKEN) });
  assert.equal(peek.status, 404);

  const join = await request(`/api/projects/${projectId}/join`, { method: "POST", headers: auth(DAVE_TOKEN) });
  assert.equal(join.status, 404);

  // ...and can't find Test University students or DM them
  const search = await request("/api/users/search?q=clerk", { headers: auth(DAVE_TOKEN) });
  const alice = await User.findOne({ clerkId: "clerk_test_alice_123" });
  const dm = await request("/api/conversations/direct", {
    method: "POST",
    headers: auth(DAVE_TOKEN),
    body: { recipientId: alice._id.toString() },
  });
  assert.equal(dm.status, 404);
  assert.ok(search.data.users.every((u) => u.email === undefined), "search never returns emails");
});

test("19. Non-members don't see teammates' emails", async () => {
  const charlieView = await request(`/api/projects/${projectId}`, { headers: auth(CHARLIE_TOKEN) });
  assert.equal(charlieView.status, 200);
  assert.equal(charlieView.data.project.creatorId.email, undefined);
  assert.ok(charlieView.data.project.members.every((m) => m.email === undefined));
});

test("20. Campus admin console is admin-only and campus-scoped", async () => {
  const denied = await request("/api/admin/overview", { headers: auth(BOB_TOKEN) });
  assert.equal(denied.status, 403);

  await User.updateOne({ clerkId: "clerk_test_alice_123" }, { role: "campus_admin" });

  const overview = await request("/api/admin/overview", { headers: auth(ALICE_TOKEN) });
  assert.equal(overview.status, 200);
  assert.ok(overview.data.metrics.totalUsers >= 3);
  assert.ok(overview.data.metrics.totalProjects >= 1);
  assert.ok(Array.isArray(overview.data.topSkills));

  const users = await request("/api/admin/users", { headers: auth(ALICE_TOKEN) });
  assert.equal(users.status, 200);
  assert.ok(!users.data.users.some((u) => u.name === "Dave"), "other campus users are invisible");

  // Admin can't touch another campus's user
  const dave = await User.findOne({ clerkId: "clerk_test_dave_other" });
  const cross = await request(`/api/admin/users/${dave._id}`, {
    method: "PUT",
    headers: auth(ALICE_TOKEN),
    body: { isSuspended: true },
  });
  assert.equal(cross.status, 404);

  // Only admin can't demote herself
  const alice = await User.findOne({ clerkId: "clerk_test_alice_123" });
  const selfDemote = await request(`/api/admin/users/${alice._id}`, {
    method: "PUT",
    headers: auth(ALICE_TOKEN),
    body: { role: "student" },
  });
  assert.equal(selfDemote.status, 400);

  const csv = await fetch(`${baseUrl}/api/admin/export/users.csv`, { headers: auth(ALICE_TOKEN) });
  assert.equal(csv.status, 200);
  const text = await csv.text();
  assert.ok(text.startsWith('"Name","Email"'));
  assert.ok(!text.includes("Dave"));
});

test("21. Project approval workflow", async () => {
  await Campus.updateOne({ _id: testCampus._id }, { "settings.requireProjectApproval": true });
  (await import("../services/campus.js")).invalidateCampus(testCampus._id);

  const create = await request("/api/projects", {
    method: "POST",
    headers: auth(BOB_TOKEN),
    body: {
      title: "Needs Approval",
      description: "Pending until an admin approves",
      category: "Web Development",
      requiredSkills: ["React"],
      teamSize: 4,
      deadline: futureDate(),
    },
  });
  assert.equal(create.status, 201);
  assert.equal(create.data.project.approvalStatus, "pending");
  const pid = create.data.project._id;

  // Hidden from other students until approved
  const charlieList = await request("/api/projects", { headers: auth(CHARLIE_TOKEN) });
  assert.ok(!charlieList.data.projects.some((p) => p._id === pid));
  const charlieGet = await request(`/api/projects/${pid}`, { headers: auth(CHARLIE_TOKEN) });
  assert.equal(charlieGet.status, 404);

  const queue = await request("/api/admin/projects?approvalStatus=pending", { headers: auth(ALICE_TOKEN) });
  assert.ok(queue.data.projects.some((p) => p._id === pid));

  const approve = await request(`/api/admin/projects/${pid}`, {
    method: "PUT",
    headers: auth(ALICE_TOKEN),
    body: { approvalStatus: "approved", featured: true },
  });
  assert.equal(approve.status, 200);

  const after = await request("/api/projects", { headers: auth(CHARLIE_TOKEN) });
  assert.ok(after.data.projects.some((p) => p._id === pid && p.featured));

  const bobNotifs = await Notification.find({ type: "project_approved" }).lean();
  assert.ok(bobNotifs.length >= 1);

  await Campus.updateOne({ _id: testCampus._id }, { "settings.requireProjectApproval": false });
  (await import("../services/campus.js")).invalidateCampus(testCampus._id);
});

test("22. Owner invites a suggested teammate; invitee accepts", async () => {
  await User.updateOne({ clerkId: "clerk_test_charlie_789" }, { skills: ["React", "Node.js"], "availability.hoursPerWeek": 12 });

  const create = await request("/api/projects", {
    method: "POST",
    headers: auth(BOB_TOKEN),
    body: {
      title: "Invite Flow",
      description: "Testing invitations",
      category: "Web Development",
      requiredSkills: ["React", "Node.js"],
      teamSize: 2,
      deadline: futureDate(),
    },
  });
  const pid = create.data.project._id;

  const sugg = await request(`/api/projects/${pid}/suggested-members`, { headers: auth(BOB_TOKEN) });
  assert.equal(sugg.status, 200);
  const charlie = sugg.data.suggestions.find((s) => s.user.name !== undefined && s.matchedSkills.length === 2);
  assert.ok(charlie, "Charlie should be suggested with both skills");
  assert.ok(!sugg.data.suggestions.some((s) => s.user.name === "Dave"), "never suggests other campuses");

  const notOwner = await request(`/api/projects/${pid}/suggested-members`, { headers: auth(CHARLIE_TOKEN) });
  assert.equal(notOwner.status, 403);

  const invite = await request(`/api/projects/${pid}/invitations`, {
    method: "POST",
    headers: auth(BOB_TOKEN),
    body: { inviteeId: charlie.user._id, message: "Join us!" },
  });
  assert.equal(invite.status, 201);

  const dup = await request(`/api/projects/${pid}/invitations`, {
    method: "POST",
    headers: auth(BOB_TOKEN),
    body: { inviteeId: charlie.user._id },
  });
  assert.equal(dup.status, 409);

  const dave = await User.findOne({ clerkId: "clerk_test_dave_other" });
  const crossInvite = await request(`/api/projects/${pid}/invitations`, {
    method: "POST",
    headers: auth(BOB_TOKEN),
    body: { inviteeId: dave._id.toString() },
  });
  assert.equal(crossInvite.status, 404);

  const mine = await request("/api/invitations", { headers: auth(CHARLIE_TOKEN) });
  assert.equal(mine.data.invitations.length, 1);

  const accept = await request(`/api/invitations/${invite.data.invitation._id}/accept`, {
    method: "PUT",
    headers: auth(CHARLIE_TOKEN),
  });
  assert.equal(accept.status, 200);
  assert.equal(accept.data.project.members.length, 2);
  assert.equal(accept.data.project.isOpen, false, "team of 2 is now full");

  // Charlie is in the team chat
  const conv = await Conversation.findOne({ type: "project", projectId: pid }).lean();
  assert.ok(conv.participants.some((p) => p.toString() === charlie.user._id));
});

test("23. Reports, moderation actions and suspension", async () => {
  const charlie = await User.findOne({ clerkId: "clerk_test_charlie_789" });

  const report = await request("/api/reports", {
    method: "POST",
    headers: auth(BOB_TOKEN),
    body: { targetType: "user", targetId: charlie._id.toString(), reason: "spam", details: "Spamming chat" },
  });
  assert.equal(report.status, 201);

  const again = await request("/api/reports", {
    method: "POST",
    headers: auth(BOB_TOKEN),
    body: { targetType: "user", targetId: charlie._id.toString(), reason: "spam" },
  });
  assert.equal(again.status, 409);

  const dave = await User.findOne({ clerkId: "clerk_test_dave_other" });
  const crossReport = await request("/api/reports", {
    method: "POST",
    headers: auth(BOB_TOKEN),
    body: { targetType: "user", targetId: dave._id.toString(), reason: "spam" },
  });
  assert.equal(crossReport.status, 404);

  const queue = await request("/api/admin/reports?status=open", { headers: auth(ALICE_TOKEN) });
  const item = queue.data.reports.find((r) => r._id === report.data.report._id);
  assert.ok(item);
  assert.ok(item.target.label, "report shows what was reported");

  const resolve = await request(`/api/admin/reports/${item._id}`, {
    method: "PUT",
    headers: auth(ALICE_TOKEN),
    body: { status: "resolved", action: "suspend_user", resolutionNote: "Warned and suspended" },
  });
  assert.equal(resolve.status, 200);

  const blocked = await request("/api/projects", { headers: auth(CHARLIE_TOKEN) });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.data.code, "SUSPENDED");

  // Admin lifts the suspension
  const lift = await request(`/api/admin/users/${charlie._id}`, {
    method: "PUT",
    headers: auth(ALICE_TOKEN),
    body: { isSuspended: false },
  });
  assert.equal(lift.status, 200);
  const ok = await request("/api/projects", { headers: auth(CHARLIE_TOKEN) });
  assert.equal(ok.status, 200);
});

test("24. Announcements and campus branding", async () => {
  const post = await request("/api/admin/announcements", {
    method: "POST",
    headers: auth(ALICE_TOKEN),
    body: { title: "Hackathon this Friday", body: "Form your teams now!", type: "event", pinned: true, notify: true },
  });
  assert.equal(post.status, 201);
  assert.ok(post.data.notified >= 2);

  const forbidden = await request("/api/admin/announcements", {
    method: "POST",
    headers: auth(BOB_TOKEN),
    body: { title: "x", body: "y" },
  });
  assert.equal(forbidden.status, 403);

  const feed = await request("/api/campus/announcements", { headers: auth(BOB_TOKEN) });
  assert.equal(feed.data.announcements[0].title, "Hackathon this Friday");

  const otherFeed = await request("/api/campus/announcements", { headers: auth(DAVE_TOKEN) });
  assert.equal(otherFeed.data.announcements.length, 0, "announcements stay inside their campus");

  const badColor = await request("/api/admin/settings", {
    method: "PUT",
    headers: auth(ALICE_TOKEN),
    body: { branding: { primaryColor: "red" } },
  });
  assert.equal(badColor.status, 400);

  const clash = await request("/api/admin/settings", {
    method: "PUT",
    headers: auth(ALICE_TOKEN),
    body: { emailDomains: ["other.edu"] },
  });
  assert.equal(clash.status, 409, "can't steal another campus's domain");

  const brand = await request("/api/admin/settings", {
    method: "PUT",
    headers: auth(ALICE_TOKEN),
    body: { branding: { primaryColor: "#0f766e", tagline: "Build together" } },
  });
  assert.equal(brand.status, 200);
  const current = await request("/api/campus/current", { headers: auth(BOB_TOKEN) });
  assert.equal(current.data.campus.branding.primaryColor, "#0f766e");
});

test("25. Platform owner onboards a campus from a request", async () => {
  process.env.SUPER_ADMIN_EMAILS = "boss@platform.io";
  await User.create({ clerkId: "clerk_test_boss_platform", name: "Boss", email: "boss@platform.io" });

  const denied = await request("/api/platform/campuses", { headers: auth(ALICE_TOKEN) });
  assert.equal(denied.status, 403, "campus admins are not platform admins");

  const leads = await request("/api/platform/requests", { headers: auth(BOSS_TOKEN) });
  assert.equal(leads.status, 200);
  const lead = leads.data.requests.find((r) => r.emailDomain === "unknown-college.ac.in");
  assert.ok(lead);
  assert.equal(lead.waitingStudents, 1, "shows students already waiting from that domain");

  const approve = await request(`/api/platform/requests/${lead._id}`, {
    method: "PUT",
    headers: auth(BOSS_TOKEN),
    body: { status: "approved", makeRequesterAdmin: true },
  });
  assert.equal(approve.status, 200);
  assert.ok(approve.data.campus);

  // Erin is now placed in the new campus automatically, as its admin
  const erin = await request("/api/campus/current", { headers: auth(ERIN_TOKEN) });
  assert.equal(erin.data.status, "ok");
  assert.equal(erin.data.campus.name, "Unknown College");
  assert.equal(erin.data.isCampusAdmin, true);

  const create = await request("/api/platform/campuses", {
    method: "POST",
    headers: auth(BOSS_TOKEN),
    body: { name: "Seat Limited U", emailDomains: ["seat.edu"], plan: "standard", seatLimit: 1 },
  });
  assert.equal(create.status, 201);

  const dupDomain = await request("/api/platform/campuses", {
    method: "POST",
    headers: auth(BOSS_TOKEN),
    body: { name: "Dup", emailDomains: ["seat.edu"] },
  });
  assert.equal(dupDomain.status, 409);

  // Seat limit enforced
  await User.create({ clerkId: "clerk_test_seat1", name: "S1", email: "s1@seat.edu" });
  await User.create({ clerkId: "clerk_test_seat2", name: "S2", email: "s2@seat.edu" });
  const s1 = await request("/api/campus/current", { headers: auth(createJwt("clerk_test_seat1")) });
  assert.equal(s1.data.status, "ok");
  const s2 = await request("/api/projects", { headers: auth(createJwt("clerk_test_seat2")) });
  assert.equal(s2.status, 403);
  assert.equal(s2.data.code, "SEAT_LIMIT");

  // Suspending a campus locks it out
  await request(`/api/platform/campuses/${create.data.campus._id}`, {
    method: "PUT",
    headers: auth(BOSS_TOKEN),
    body: { status: "suspended" },
  });
  const locked = await request("/api/projects", { headers: auth(createJwt("clerk_test_seat1")) });
  assert.equal(locked.status, 403);
  assert.equal(locked.data.code, "CAMPUS_SUSPENDED");
});

test("26. Public showcase page and sales lead form", async () => {
  const notPublic = await fetch(`${baseUrl}/api/public/showcase/${projectId}`);
  assert.equal(notPublic.status, 404);

  const publish = await request(`/api/projects/${projectId}`, {
    method: "PUT",
    headers: auth(ALICE_TOKEN),
    body: { showcase: { isPublic: true, repoUrl: "https://github.com/x/y", summary: "We built it" } },
  });
  assert.equal(publish.status, 200);

  const badRepo = await request(`/api/projects/${projectId}`, {
    method: "PUT",
    headers: auth(ALICE_TOKEN),
    body: { showcase: { demoUrl: "javascript:alert(1)" } },
  });
  assert.equal(badRepo.status, 400);

  const pub = await fetch(`${baseUrl}/api/public/showcase/${projectId}`);
  assert.equal(pub.status, 200);
  const data = await pub.json();
  assert.equal(data.project.showcase.summary, "We built it");
  assert.ok(data.project.members.every((m) => m.email === undefined), "public page never exposes emails");
  assert.equal(data.project.whatsappNumber, undefined);

  const lead = await fetch(`${baseUrl}/api/public/campus-requests`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contactName: "Dean Smith",
      contactEmail: "dean@bigcollege.edu",
      collegeName: "Big College",
      emailDomain: "bigcollege.edu",
      role: "admin",
      estimatedStudents: 5000,
    }),
  });
  assert.equal(lead.status, 201);

  const badLead = await fetch(`${baseUrl}/api/public/campus-requests`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contactName: "x", contactEmail: "nope", collegeName: "y", emailDomain: "z" }),
  });
  assert.equal(badLead.status, 400);
});
