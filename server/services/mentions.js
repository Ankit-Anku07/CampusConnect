/**
 * Mentions are stored inline as @[Display Name](userId). The client inserts
 * them from the @-picker; the server only trusts ids that belong to the
 * conversation / project, so a forged token can't ping arbitrary users.
 */
const TOKEN = /@\[([^\]\n]{1,80})\]\(([a-f0-9]{24})\)/g;

export function extractMentionIds(text) {
  const ids = new Set();
  for (const m of String(text || "").matchAll(TOKEN)) ids.add(m[2]);
  return [...ids];
}

/** "@[Priya](id) can you review?" -> "@Priya can you review?" (previews, emails, notifications) */
export function mentionsToPlain(text) {
  return String(text || "").replace(TOKEN, "@$1");
}

/** Keep only ids that are allowed (members/participants) and aren't the author. */
export function allowedMentions(text, allowedIds, authorId) {
  const allowed = new Set(allowedIds.map(String));
  return extractMentionIds(text).filter((id) => allowed.has(id) && id !== String(authorId));
}
