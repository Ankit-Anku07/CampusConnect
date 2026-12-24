import User from "../models/User.js";
import { createNotification } from "../utils/notifications.js";
import { getCampusCached } from "./campus.js";
import { sendEmail, unsubscribeUrl, appUrl } from "./email.js";
import { layout, esc } from "./emailTemplates.js";
import { mentionsToPlain } from "./mentions.js";

const AWAY_MS = 30 * 60_000; // only email people who haven't been active for 30 min

/**
 * Notify mentioned users: always in-app (real-time), plus an email when they
 * aren't currently using the app and haven't opted out of mention emails.
 */
export async function notifyMentions({ mentionIds, author, text, contextTitle, link, projectId = null }) {
  if (!mentionIds?.length) return 0;
  const plain = mentionsToPlain(text);
  const preview = plain.length > 140 ? `${plain.slice(0, 140)}…` : plain;
  const users = await User.find({ _id: { $in: mentionIds }, isSuspended: false })
    .select("name email emailPrefs emailToken lastActiveAt campusId")
    .lean();

  for (const u of users) {
    await createNotification({
      recipientId: u._id,
      senderId: author._id,
      type: "mention",
      title: `${author.name} mentioned you`,
      message: `in ${contextTitle}: "${preview}"`,
      link,
      projectId,
    });

    const away = !u.lastActiveAt || Date.now() - new Date(u.lastActiveAt).getTime() > AWAY_MS;
    if (u.email && away && u.emailPrefs?.mentions !== false) {
      const campus = await getCampusCached(u.campusId);
      const unsubscribe = await unsubscribeUrl(u, "mentions");
      const url = appUrl(link);
      await sendEmail({
        to: u.email,
        subject: `${author.name} mentioned you in ${contextTitle}`,
        html: layout({
          campus,
          preheader: preview,
          heading: `${author.name} mentioned you`,
          intro: `In <strong>${esc(contextTitle)}</strong>:`,
          sections: `<blockquote style="margin:0;padding:12px 16px;border-left:4px solid #cbd5e1;background:#f8fafc;color:#334155;font-size:14px;border-radius:6px">${esc(preview)}</blockquote>`,
          cta: { url, label: "Reply" },
          unsubscribe,
          unsubscribeLabel: "Turn off mention emails",
        }),
        text: `${author.name} mentioned you in ${contextTitle}:\n\n"${preview}"\n\nReply: ${url}\n\nTurn off mention emails: ${unsubscribe}`,
        unsubscribe,
      });
    }
  }
  return users.length;
}
