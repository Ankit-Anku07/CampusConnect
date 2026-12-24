import { assignCampus, getCampusCached, isSuperAdmin } from "../services/campus.js";

/**
 * Runs after requireDbUser. Attaches req.campus / req.isSuperAdmin, places
 * new users into their campus by email domain, and blocks suspended accounts.
 */
export async function attachCampus(req, res, next) {
  try {
    const user = req.dbUser;
    req.isSuperAdmin = isSuperAdmin(user);

    if (user.isSuspended && !req.isSuperAdmin) {
      return res.status(403).json({
        code: "SUSPENDED",
        message: user.suspendedReason
          ? `Your account is suspended: ${user.suspendedReason}`
          : "Your account has been suspended by your campus admin.",
      });
    }

    if (!user.campusId) {
      const result = await assignCampus(user);
      req.campusAssignment = result.reason || "ASSIGNED";
    }

    req.campus = user.campusId ? await getCampusCached(user.campusId) : null;

    if (req.campus?.status === "suspended" && !req.isSuperAdmin) {
      return res.status(403).json({
        code: "CAMPUS_SUSPENDED",
        message: "Your campus subscription is inactive. Please contact your campus administrator.",
      });
    }

    // Throttled "last seen" for admin engagement metrics (at most every 10 min)
    const last = user.lastActiveAt ? new Date(user.lastActiveAt).getTime() : 0;
    if (Date.now() - last > 10 * 60 * 1000) {
      // Awaited (one cheap write per 10 min) so "is this user online?" checks are consistent
      await user.constructor.updateOne({ _id: user._id }, { lastActiveAt: new Date() }).catch(() => {});
    }

    next();
  } catch (error) {
    console.error("attachCampus error:", error);
    res.status(500).json({ message: "Failed to load campus" });
  }
}

export function requireCampus(req, res, next) {
  if (!req.campus) {
    return res.status(403).json({
      code: req.campusAssignment === "SEAT_LIMIT" ? "SEAT_LIMIT" : "NO_CAMPUS",
      message:
        req.campusAssignment === "SEAT_LIMIT"
          ? "Your campus has reached its seat limit. Ask your campus admin to upgrade."
          : "Your college isn't on CampusConnect yet.",
    });
  }
  next();
}

export function isCampusAdmin(req) {
  return Boolean(req.campus) && (req.dbUser.role === "campus_admin" || req.isSuperAdmin);
}

export function requireCampusAdmin(req, res, next) {
  if (!isCampusAdmin(req)) {
    return res.status(403).json({ message: "Campus admin access required" });
  }
  next();
}

export function requireSuperAdmin(req, res, next) {
  if (!req.isSuperAdmin) {
    return res.status(403).json({ message: "Platform admin access required" });
  }
  next();
}

/** True when a document belongs to the requester's campus. */
export function inMyCampus(req, doc) {
  const docCampus = doc?.campusId?._id || doc?.campusId;
  return Boolean(req.campus && docCampus && docCampus.toString() === req.campus._id.toString());
}
