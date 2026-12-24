import Campus from "../models/Campus.js";
import User from "../models/User.js";

const DOMAIN_RE = /^(?=.{3,100}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;

export function normalizeDomain(value) {
  return String(value || "").trim().toLowerCase().replace(/^@/, "");
}

export function isValidDomain(value) {
  return DOMAIN_RE.test(normalizeDomain(value));
}

export function emailDomain(email) {
  const at = String(email || "").lastIndexOf("@");
  return at === -1 ? "" : normalizeDomain(String(email).slice(at + 1));
}

/** Platform owners, configured by env (never stored in the DB, so it can't be self-granted). */
export function isSuperAdmin(user) {
  const list = (process.env.SUPER_ADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return Boolean(user?.email) && list.includes(String(user.email).toLowerCase());
}

/**
 * Match an email to a campus. "students.iitd.ac.in" also matches a campus that
 * lists "iitd.ac.in" (sub-domains of a college domain belong to that college).
 */
export async function findCampusForEmail(email) {
  const domain = emailDomain(email);
  if (domain) {
    const parts = domain.split(".");
    const candidates = parts.slice(0, -1).map((_, i) => parts.slice(i).join("."));
    const campus = await Campus.findOne({ emailDomains: { $in: candidates }, status: "active" }).lean();
    if (campus) return campus;
  }
  return Campus.findOne({ openEnrollment: true, status: "active" }).sort({ createdAt: 1 }).lean();
}

// ── Tiny TTL cache: the campus doc is read on every request ──────────────────
const cache = new Map();
const TTL_MS = 30_000;

export async function getCampusCached(campusId) {
  if (!campusId) return null;
  const key = campusId.toString();
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.campus;
  const campus = await Campus.findById(campusId).lean();
  cache.set(key, { campus, expires: Date.now() + TTL_MS });
  return campus;
}

export function invalidateCampus(campusId) {
  if (campusId) cache.delete(campusId.toString());
}

/**
 * Put a campus-less user into the right campus (by email domain or open
 * enrollment). Returns { campus } or { reason } when they can't be placed.
 */
export async function assignCampus(user) {
  const campus = await findCampusForEmail(user.email);
  if (!campus) return { reason: "NO_CAMPUS" };

  if (campus.seatLimit > 0) {
    const used = await User.countDocuments({ campusId: campus._id });
    if (used >= campus.seatLimit) return { reason: "SEAT_LIMIT" };
  }

  user.campusId = campus._id;
  const email = String(user.email || "").toLowerCase();
  if (email && (campus.pendingAdminEmails || []).includes(email)) {
    user.role = "campus_admin";
    await Campus.updateOne({ _id: campus._id }, { $pull: { pendingAdminEmails: email } });
    invalidateCampus(campus._id);
  }
  await user.save();
  return { campus };
}

/** Public, client-safe view of a campus. */
export function publicCampus(campus) {
  if (!campus) return null;
  return {
    _id: campus._id,
    name: campus.name,
    slug: campus.slug,
    branding: campus.branding,
    settings: campus.settings,
    plan: campus.plan,
    status: campus.status,
  };
}

export function slugify(value) {
  return (
    String(value || "")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "campus"
  );
}
