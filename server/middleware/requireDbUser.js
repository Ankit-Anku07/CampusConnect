import { getAuth, clerkClient, verifyToken } from "@clerk/express";
import User from "../models/User.js";

/**
 * SECURITY: the original code fell back to *decoding* the Bearer JWT without
 * verifying its signature, so anyone could forge `{"sub":"<any user>"}` and
 * act as that user. Tokens are now verified by Clerk (clerkMiddleware for HTTP,
 * verifyToken for sockets). The decode-only path survives solely for the
 * automated test suite and is refused in production.
 */
export function insecureTestAuthEnabled() {
  return (
    process.env.ALLOW_INSECURE_TEST_AUTH === "true" &&
    process.env.NODE_ENV !== "production"
  );
}

function stripBearer(token) {
  if (!token || typeof token !== "string") return null;
  return token.startsWith("Bearer ") ? token.slice(7).trim() : token.trim();
}

function decodeUnverifiedSub(rawToken) {
  try {
    const parts = rawToken.split(".");
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(Buffer.from(base64, "base64").toString("utf8"));
    return payload.sub || null;
  } catch {
    return null;
  }
}

/** Resolve the Clerk user id for an HTTP request (verified by clerkMiddleware). */
export function resolveUserId(req) {
  try {
    const auth = getAuth(req);
    if (auth?.userId) return auth.userId;
  } catch {
    // clerkMiddleware not mounted (test harness) — fall through
  }

  if (insecureTestAuthEnabled()) {
    const raw = stripBearer(req.headers.authorization);
    return raw ? decodeUnverifiedSub(raw) : null;
  }

  return null;
}

/** Verify a raw or "Bearer "-prefixed session token and return its user id. */
export async function verifySessionToken(token) {
  const raw = stripBearer(token);
  if (!raw) return null;

  if (insecureTestAuthEnabled()) return decodeUnverifiedSub(raw);

  const result = await verifyToken(raw, {
    secretKey: process.env.CLERK_SECRET_KEY,
    // Optional PEM public key: verifies locally without fetching Clerk's JWKS
    ...(process.env.CLERK_JWT_KEY ? { jwtKey: process.env.CLERK_JWT_KEY } : {}),
  });
  // Handle both return styles across Clerk SDK versions
  if (result?.errors?.length) throw result.errors[0];
  const payload = result?.data ?? result;
  return payload?.sub || null;
}

export function requireClerkAuth(req, res, next) {
  const userId = resolveUserId(req);
  if (!userId) {
    return res.status(401).json({ message: "Unauthorized: please sign in" });
  }
  req.resolvedUserId = userId;
  next();
}

export async function requireDbUser(req, res, next) {
  try {
    const userId = req.resolvedUserId || resolveUserId(req);
    if (!userId) {
      return res.status(401).json({ message: "Unauthorized: please sign in" });
    }

    let user = await User.findOne({ clerkId: userId });
    if (!user) {
      let name = "Student";
      let email = "";

      try {
        if (clerkClient?.users?.getUser) {
          const clerkUser = await clerkClient.users.getUser(userId);
          if (clerkUser) {
            name =
              [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(" ") ||
              clerkUser.username ||
              "Student";
            const primary = clerkUser.emailAddresses?.find(
              (e) => e.id === clerkUser.primaryEmailAddressId
            );
            email = primary?.emailAddress || clerkUser.emailAddresses?.[0]?.emailAddress || "";
          }
        }
      } catch (clerkErr) {
        console.warn("Clerk user lookup note:", clerkErr.message);
      }

      user = await User.findOneAndUpdate(
        { clerkId: userId },
        {
          $setOnInsert: {
            clerkId: userId,
            name,
            email,
            skills: [],
            interests: [],
            college: "",
            branch: "",
            year: "",
            bio: "",
            github: "",
            linkedin: "",
          },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
    }

    req.dbUser = user;
    next();
  } catch (error) {
    console.error("requireDbUser error:", error);
    res.status(500).json({ message: error.message || "Failed to load user profile" });
  }
}

