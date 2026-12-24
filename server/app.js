import express from "express";
import cors from "cors";
import { clerkMiddleware, getAuth } from "@clerk/express";
import { rateLimit, ipKeyGenerator } from "express-rate-limit";
import { requireClerkAuth, requireDbUser } from "./middleware/requireDbUser.js";
import { attachCampus, requireCampus, requireCampusAdmin, requireSuperAdmin } from "./middleware/tenant.js";
import { corsOriginCallback } from "./utils/origins.js";

import userRoutes from "./routes/users.js";
import projectRoutes from "./routes/projects.js";
import joinRequestRoutes from "./routes/joinRequests.js";
import taskRoutes from "./routes/tasks.js";
import milestoneRoutes from "./routes/milestones.js";
import resourceRoutes from "./routes/resources.js";
import activityRoutes from "./routes/activity.js";
import conversationRoutes from "./routes/conversations.js";
import notificationRoutes from "./routes/notifications.js";
import analyticsRoutes from "./routes/analytics.js";
import meetingRoutes from "./routes/meetings.js";
import campusRoutes from "./routes/campus.js";
import invitationRoutes from "./routes/invitations.js";
import reportRoutes from "./routes/reports.js";
import adminRoutes from "./routes/admin.js";
import platformRoutes from "./routes/platform.js";
import publicRoutes from "./routes/public.js";

/**
 * Builds the Express app. The production server and the test-suite use the
 * same wiring; tests pass { verifyAuth: false, rateLimits: false }.
 */
export function createApp({ verifyAuth = true, rateLimits = true } = {}) {
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  // Minimal security headers (the API serves JSON only)
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    next();
  });

  app.use(cors({ origin: corsOriginCallback, credentials: true }));
  app.use(express.json({ limit: "200kb" }));

  if (verifyAuth) {
    // Verifies the Clerk session token (signature, expiry) on every request.
    // A malformed/forged token makes Clerk throw — answer 401, not a 500.
    const verifyClerkSession = clerkMiddleware();
    app.use((req, res, next) => {
      verifyClerkSession(req, res, (err) => {
        if (err) return res.status(401).json({ message: "Invalid or expired session token" });
        next();
      });
    });
  }

  if (rateLimits) {
    // Keyed per signed-in user, not per IP: a whole campus often shares one NAT IP.
    const keyByUser = (req) => {
      try {
        const id = getAuth(req)?.userId;
        if (id) return `u:${id}`;
      } catch {
        /* not signed in */
      }
      return `ip:${ipKeyGenerator(req.ip)}`;
    };
    const common = { standardHeaders: "draft-7", legacyHeaders: false, keyGenerator: keyByUser };

    app.use("/api", rateLimit({ ...common, windowMs: 15 * 60 * 1000, limit: 1500 }));
    app.use(
      "/api",
      rateLimit({
        ...common,
        windowMs: 60 * 1000,
        limit: 60,
        skip: (req) => req.method === "GET",
        message: { message: "You're doing that too fast. Please wait a minute." },
      })
    );
    app.use(
      "/api/public",
      rateLimit({
        ...common,
        windowMs: 60 * 60 * 1000,
        limit: 20,
        skip: (req) => req.method === "GET",
        message: { message: "Too many submissions. Please try again later." },
      })
    );
  }

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, version: "3.0.0", platform: "CampusConnect" });
  });

  // Unauthenticated: sales lead form + public project showcase pages
  // (urlencoded: mail clients' one-click unsubscribe POSTs a form body)
  app.use("/api/public", express.urlencoded({ extended: false, limit: "10kb" }), publicRoutes);

  const authChain = [requireClerkAuth, requireDbUser, attachCampus];
  const campusChain = [...authChain, requireCampus];

  // Work without a campus (onboarding: "my college isn't here yet")
  app.use("/api/campus", ...authChain, campusRoutes);
  app.use("/api/users", ...authChain, userRoutes);
  app.use("/api/platform", ...authChain, requireSuperAdmin, platformRoutes);

  // Tenant-scoped
  app.use("/api/projects", ...campusChain, projectRoutes);
  app.use("/api/join-requests", ...campusChain, joinRequestRoutes);
  app.use("/api/invitations", ...campusChain, invitationRoutes);
  app.use("/api/reports", ...campusChain, reportRoutes);
  app.use("/api/admin", ...campusChain, requireCampusAdmin, adminRoutes);
  app.use("/api/tasks", ...campusChain, taskRoutes);
  app.use("/api/milestones", ...campusChain, milestoneRoutes);
  app.use("/api/resources", ...campusChain, resourceRoutes);
  app.use("/api/activity", ...campusChain, activityRoutes);
  app.use("/api/conversations", ...campusChain, conversationRoutes);
  app.use("/api/notifications", ...authChain, notificationRoutes);
  app.use("/api/analytics", ...campusChain, analyticsRoutes);
  app.use("/api/meetings", ...campusChain, meetingRoutes);

  app.use("/api", (_req, res) => {
    res.status(404).json({ message: "API route not found" });
  });

  app.use((err, _req, res, _next) => {
    console.error("Global express error:", err);
    const status = err.status || err.statusCode || 500;
    // Don't leak internal error details (stack traces, DB messages) on 500s
    res.status(status).json({ message: status >= 500 ? "Server error" : err.message });
  });

  return app;
}
