import express from "express";
import Campus from "../models/Campus.js";
import CampusRequest from "../models/CampusRequest.js";
import User from "../models/User.js";
import Project from "../models/Project.js";
import { cleanString, isValidObjectId } from "../utils/validation.js";
import { invalidateCampus, isValidDomain, normalizeDomain, slugify } from "../services/campus.js";

/**
 * Platform-owner console (SUPER_ADMIN_EMAILS). Onboards colleges that buy the
 * product: create campuses, set plans/seat limits, review inbound requests.
 */
const router = express.Router();

router.param("id", (req, res, next, value) => {
  if (!isValidObjectId(value)) return res.status(400).json({ message: "Invalid id" });
  next();
});

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function parseDomains(list) {
  if (!Array.isArray(list)) return { domains: [] };
  const domains = [...new Set(list.map(normalizeDomain).filter(Boolean))];
  const bad = domains.find((d) => !isValidDomain(d));
  return bad ? { error: `"${bad}" is not a valid domain` } : { domains };
}

async function uniqueSlug(base) {
  let slug = slugify(base);
  for (let i = 2; await Campus.exists({ slug }); i++) slug = `${slugify(base)}-${i}`;
  return slug;
}

/** Make `email` an admin of `campus` now if they've signed up, else on first sign-in. */
async function grantAdmin(campus, email) {
  const user = await User.findOne({ email: new RegExp(`^${email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") });
  if (user && (!user.campusId || user.campusId.toString() === campus._id.toString())) {
    user.campusId = campus._id;
    user.role = "campus_admin";
    await user.save();
    return "granted";
  }
  if (!campus.pendingAdminEmails.includes(email)) campus.pendingAdminEmails.push(email);
  await campus.save();
  return "pending";
}

// ── GET /api/platform/overview ─────────────────────────────────────────────
router.get("/overview", async (_req, res) => {
  try {
    const [campuses, users, projects, newRequests, byPlan] = await Promise.all([
      Campus.countDocuments(),
      User.countDocuments(),
      Project.countDocuments(),
      CampusRequest.countDocuments({ status: "new" }),
      Campus.aggregate([{ $group: { _id: "$plan", count: { $sum: 1 } } }]),
    ]);
    res.json({ campuses, users, projects, newRequests, byPlan: byPlan.map((p) => ({ plan: p._id, count: p.count })) });
  } catch (error) {
    console.error("GET /platform/overview error:", error);
    res.status(500).json({ message: "Failed to load overview" });
  }
});

// ── Campuses ───────────────────────────────────────────────────────────────
router.get("/campuses", async (_req, res) => {
  try {
    const campuses = await Campus.find().sort({ createdAt: -1 }).lean();
    const counts = await User.aggregate([{ $group: { _id: "$campusId", count: { $sum: 1 } } }]);
    const map = new Map(counts.map((c) => [String(c._id), c.count]));
    res.json({ campuses: campuses.map((c) => ({ ...c, userCount: map.get(String(c._id)) || 0 })) });
  } catch (error) {
    console.error("GET /platform/campuses error:", error);
    res.status(500).json({ message: "Failed to load campuses" });
  }
});

router.post("/campuses", async (req, res) => {
  try {
    const name = cleanString(req.body.name, 150);
    if (!name) return res.status(400).json({ message: "Campus name is required" });

    const { domains, error } = parseDomains(req.body.emailDomains);
    if (error) return res.status(400).json({ message: error });
    if (!domains.length && !req.body.openEnrollment) {
      return res.status(400).json({ message: "Add at least one college email domain" });
    }
    if (domains.length && (await Campus.exists({ emailDomains: { $in: domains } }))) {
      return res.status(409).json({ message: "A campus with one of these domains already exists" });
    }

    const campus = await Campus.create({
      name,
      slug: await uniqueSlug(req.body.slug || name),
      emailDomains: domains,
      openEnrollment: Boolean(req.body.openEnrollment),
      plan: ["trial", "standard", "premium"].includes(req.body.plan) ? req.body.plan : "trial",
      seatLimit: Math.max(0, parseInt(req.body.seatLimit, 10) || 0),
      branding: {
        primaryColor: /^#[0-9a-fA-F]{6}$/.test(req.body.primaryColor || "") ? req.body.primaryColor : "#4f46e5",
      },
    });

    let admin = null;
    const adminEmail = cleanString(req.body.adminEmail, 200).toLowerCase();
    if (adminEmail) {
      if (!EMAIL_RE.test(adminEmail)) return res.status(400).json({ message: "Invalid admin email" });
      admin = await grantAdmin(campus, adminEmail);
    }

    res.status(201).json({ campus, admin });
  } catch (error) {
    console.error("POST /platform/campuses error:", error);
    res.status(500).json({ message: "Failed to create campus" });
  }
});

router.put("/campuses/:id", async (req, res) => {
  try {
    const campus = await Campus.findById(req.params.id);
    if (!campus) return res.status(404).json({ message: "Campus not found" });

    const { plan, status, seatLimit, openEnrollment, emailDomains, adminEmail } = req.body;
    if (plan !== undefined) {
      if (!["trial", "standard", "premium"].includes(plan)) return res.status(400).json({ message: "Invalid plan" });
      campus.plan = plan;
    }
    if (status !== undefined) {
      if (!["active", "suspended"].includes(status)) return res.status(400).json({ message: "Invalid status" });
      campus.status = status;
    }
    if (seatLimit !== undefined) campus.seatLimit = Math.max(0, parseInt(seatLimit, 10) || 0);
    if (openEnrollment !== undefined) campus.openEnrollment = Boolean(openEnrollment);
    if (emailDomains !== undefined) {
      const { domains, error } = parseDomains(emailDomains);
      if (error) return res.status(400).json({ message: error });
      if (await Campus.exists({ _id: { $ne: campus._id }, emailDomains: { $in: domains } })) {
        return res.status(409).json({ message: "A domain already belongs to another campus" });
      }
      campus.emailDomains = domains;
    }
    await campus.save();

    let admin = null;
    if (adminEmail) {
      const email = cleanString(adminEmail, 200).toLowerCase();
      if (!EMAIL_RE.test(email)) return res.status(400).json({ message: "Invalid admin email" });
      admin = await grantAdmin(campus, email);
    }

    invalidateCampus(campus._id);
    res.json({ campus, admin });
  } catch (error) {
    console.error("PUT /platform/campuses/:id error:", error);
    res.status(500).json({ message: "Failed to update campus" });
  }
});

// ── Inbound campus requests (sales pipeline) ───────────────────────────────
router.get("/requests", async (req, res) => {
  try {
    const filter = {};
    if (["new", "contacted", "approved", "rejected"].includes(req.query.status)) filter.status = req.query.status;
    const requests = await CampusRequest.find(filter).sort({ createdAt: -1 }).limit(200).lean();
    // Demand signal: how many students from that domain already tried to sign up
    const domains = [...new Set(requests.map((r) => r.emailDomain))];
    const waiting = await User.aggregate([
      { $match: { campusId: null } },
      { $project: { domain: { $toLower: { $arrayElemAt: [{ $split: ["$email", "@"] }, 1] } } } },
      { $match: { domain: { $in: domains } } },
      { $group: { _id: "$domain", count: { $sum: 1 } } },
    ]);
    const map = new Map(waiting.map((w) => [w._id, w.count]));
    res.json({ requests: requests.map((r) => ({ ...r, waitingStudents: map.get(r.emailDomain) || 0 })) });
  } catch (error) {
    console.error("GET /platform/requests error:", error);
    res.status(500).json({ message: "Failed to load requests" });
  }
});

router.put("/requests/:id", async (req, res) => {
  try {
    const request = await CampusRequest.findById(req.params.id);
    if (!request) return res.status(404).json({ message: "Request not found" });
    const { status } = req.body;
    if (!["new", "contacted", "approved", "rejected"].includes(status)) {
      return res.status(400).json({ message: "Invalid status" });
    }

    let campus = null;
    if (status === "approved" && !request.campusId) {
      campus = await Campus.findOne({ emailDomains: request.emailDomain });
      if (!campus) {
        campus = await Campus.create({
          name: request.collegeName,
          slug: await uniqueSlug(request.collegeName),
          emailDomains: [request.emailDomain],
          plan: "trial",
        });
      }
      request.campusId = campus._id;
      if (["faculty", "admin"].includes(request.role) || req.body.makeRequesterAdmin) {
        await grantAdmin(campus, request.contactEmail);
      }
    }

    request.status = status;
    await request.save();
    res.json({ request, campus });
  } catch (error) {
    console.error("PUT /platform/requests/:id error:", error);
    res.status(500).json({ message: "Failed to update request" });
  }
});

export default router;
