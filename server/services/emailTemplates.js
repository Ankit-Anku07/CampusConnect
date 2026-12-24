/** HTML email templates. All dynamic text is escaped. */
export function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const safeColor = (c) => (/^#[0-9a-fA-F]{6}$/.test(c || "") ? c : "#4f46e5");

/**
 * Shared layout: campus-branded header, content, primary button, footer with
 * unsubscribe link. Table-based for email-client compatibility.
 */
export function layout({ campus, preheader = "", heading, intro = "", sections = "", cta, unsubscribe, unsubscribeLabel }) {
  const color = safeColor(campus?.branding?.primaryColor);
  const brand = esc(campus?.name || "CampusConnect");
  return `<!doctype html><html><body style="margin:0;background:#f1f5f9;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a">
<span style="display:none;max-height:0;overflow:hidden">${esc(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td style="background:${color};padding:20px 28px;color:#ffffff;font-weight:800;font-size:16px">${brand}</td></tr>
<tr><td style="padding:28px">
<h1 style="margin:0 0 8px;font-size:22px;line-height:1.3">${esc(heading)}</h1>
${intro ? `<p style="margin:0 0 20px;color:#475569;font-size:14px;line-height:1.6">${intro}</p>` : ""}
${sections}
${cta ? `<p style="margin:28px 0 0"><a href="${esc(cta.url)}" style="display:inline-block;background:${color};color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 22px;border-radius:10px">${esc(cta.label)}</a></p>` : ""}
</td></tr>
<tr><td style="padding:18px 28px;border-top:1px solid #e2e8f0;color:#94a3b8;font-size:12px;line-height:1.6">
Sent by ${brand} on CampusConnect.${unsubscribe ? ` <a href="${esc(unsubscribe)}" style="color:#64748b">${esc(unsubscribeLabel || "Unsubscribe")}</a>` : ""}
</td></tr></table></td></tr></table></body></html>`;
}

/** A titled list block: items are { title, meta, url }. */
export function listSection(title, items) {
  if (!items.length) return "";
  const rows = items
    .map(
      (i) => `<tr><td style="padding:10px 0;border-bottom:1px solid #f1f5f9">
<a href="${esc(i.url)}" style="color:#0f172a;font-weight:700;font-size:14px;text-decoration:none">${esc(i.title)}</a>
${i.meta ? `<div style="color:#64748b;font-size:12px;margin-top:2px">${esc(i.meta)}</div>` : ""}</td></tr>`
    )
    .join("");
  return `<h2 style="margin:24px 0 4px;font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:#64748b">${esc(title)}</h2>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>`;
}

export function statsSection(title, stats) {
  const cells = stats
    .map(
      (s) => `<td style="padding:12px;background:#f8fafc;border-radius:10px;text-align:center">
<div style="font-size:20px;font-weight:800">${esc(s.value)}</div><div style="font-size:11px;color:#64748b">${esc(s.label)}</div></td>`
    )
    .join('<td style="width:8px"></td>');
  return `<h2 style="margin:24px 0 8px;font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:#64748b">${esc(title)}</h2>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${cells}</tr></table>`;
}

export function plainList(title, items) {
  return items.length ? `\n${title}\n${items.map((i) => `- ${i.title}${i.meta ? ` (${i.meta})` : ""}: ${i.url}`).join("\n")}\n` : "";
}
