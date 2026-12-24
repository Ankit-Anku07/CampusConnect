/**
 * CORS origin policy shared by Express and Socket.IO.
 *
 * Allowed: every origin listed in CLIENT_ORIGIN (comma-separated), plus
 * localhost / 127.0.0.1 on any port outside production.
 *
 * The old check allowed any "*.vercel.app" site and any origin merely
 * *containing* "localhost" (e.g. https://localhost.evil.com).
 */
export function getAllowedOrigins() {
  return (process.env.CLIENT_ORIGIN || "")
    .split(",")
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

export function isOriginAllowed(origin, allowedOrigins = getAllowedOrigins()) {
  if (!origin) return true; // same-origin requests, curl, server-to-server
  const clean = origin.trim().replace(/\/+$/, "");
  if (allowedOrigins.includes(clean)) return true;

  if (process.env.NODE_ENV !== "production") {
    try {
      const { hostname } = new URL(clean);
      if (hostname === "localhost" || hostname === "127.0.0.1") return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function corsOriginCallback(origin, callback) {
  if (isOriginAllowed(origin)) return callback(null, true);
  const err = new Error("Not allowed by CORS");
  err.status = 403;
  return callback(err);
}
