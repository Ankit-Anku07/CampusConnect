/**
 * Returns the URL only if it is an absolute http(s) link, otherwise undefined.
 * React 18 renders `href="javascript:..."` as-is, so user-supplied links
 * (profiles, resources, attachments, meeting links) must pass through this.
 */
export function safeUrl(value) {
  if (typeof value !== "string" || !value.trim()) return undefined;
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}
