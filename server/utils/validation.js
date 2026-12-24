import mongoose from "mongoose";

/** Escape user input before using it inside a RegExp (prevents regex injection / ReDoS). */
export function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * True only for absolute http(s) URLs. `new URL()` alone also accepts
 * `javascript:` and `data:` URLs, which become stored XSS when rendered as links.
 */
export function isSafeHttpUrl(value) {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/** Coerce to a trimmed string capped at maxLen; non-strings become "". */
export function cleanString(value, maxLen = 500) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLen);
}

export function isValidObjectId(value) {
  return mongoose.isValidObjectId(value);
}
