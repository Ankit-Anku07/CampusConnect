import crypto from "crypto";
import User from "../models/User.js";

/**
 * Email delivery.
 *   EMAIL_TRANSPORT=resend  (default when RESEND_API_KEY is set) — https://resend.com
 *   EMAIL_TRANSPORT=memory  — kept in `outbox` (tests)
 *   EMAIL_TRANSPORT=console — printed to the log (default in development)
 * In production without a provider, emails are skipped with a single warning.
 */
export const outbox = [];
let warned = false;

function transport() {
  if (process.env.EMAIL_TRANSPORT) return process.env.EMAIL_TRANSPORT;
  if (process.env.RESEND_API_KEY) return "resend";
  return process.env.NODE_ENV === "production" ? "none" : "console";
}

export function appUrl(path = "") {
  return `${(process.env.APP_URL || process.env.CLIENT_ORIGIN?.split(",")[0] || "http://localhost:5173").replace(/\/+$/, "")}${path}`;
}

/** Lazily create the per-user token used in one-click unsubscribe links. */
export async function ensureEmailToken(user) {
  if (user.emailToken) return user.emailToken;
  const token = crypto.randomBytes(24).toString("hex");
  await User.updateOne({ _id: user._id, emailToken: null }, { emailToken: token });
  const fresh = await User.findById(user._id).select("emailToken").lean();
  return fresh.emailToken;
}

export async function unsubscribeUrl(user, type) {
  const token = await ensureEmailToken(user);
  return appUrl(`/unsubscribe?token=${token}&type=${type}`);
}

/**
 * RFC 8058 one-click unsubscribe: mail clients POST to this URL, so it must be
 * the API (API_PUBLIC_URL), not the web page. Without it we still offer the link.
 */
function unsubscribeHeaders(pageUrl) {
  if (!pageUrl) return undefined;
  const api = (process.env.API_PUBLIC_URL || "").replace(/\/+$/, "");
  if (!api) return { "List-Unsubscribe": `<${pageUrl}>` };
  const query = pageUrl.slice(pageUrl.indexOf("?"));
  return {
    "List-Unsubscribe": `<${api}/api/public/unsubscribe${query}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
}

export async function sendEmail({ to, subject, html, text, unsubscribe }) {
  if (!to) return { skipped: "no-recipient" };
  const mode = transport();
  const message = { to, subject, html, text, unsubscribe, headers: unsubscribeHeaders(unsubscribe) || {}, sentAt: new Date() };

  if (mode === "memory") {
    outbox.push(message);
    return { ok: true };
  }
  if (mode === "console") {
    console.log(`📧 [email] to=${to} subject="${subject}"`);
    return { ok: true };
  }
  if (mode === "resend") {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: process.env.EMAIL_FROM || "CampusConnect <notifications@resend.dev>",
          to: [to],
          subject,
          html,
          text,
          headers: message.headers,
        }),
      });
      if (!res.ok) {
        console.error("Email send failed:", res.status, (await res.text()).slice(0, 300));
        return { ok: false };
      }
      return { ok: true };
    } catch (err) {
      console.error("Email send error:", err.message);
      return { ok: false };
    }
  }
  if (!warned) {
    console.warn("⚠️  No email provider configured (set RESEND_API_KEY) — emails are not being sent.");
    warned = true;
  }
  return { skipped: "no-provider" };
}
