/** Is this a valid IANA zone like "Asia/Kolkata"? */
export function isValidTimeZone(tz) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Offset (ms) of `timeZone` from UTC at the given instant. */
function tzOffset(date, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value])
  );
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return asUtc - date.getTime();
}

/**
 * Convert a wall-clock date ("2026-02-14" or a Date at UTC midnight) plus
 * "HH:MM" in an IANA time zone into the absolute instant.
 */
export function zonedTimeToUtc(dateValue, hhmm, timeZone = "UTC") {
  const d = new Date(dateValue);
  if (isNaN(d.getTime()) || !/^\d{2}:\d{2}$/.test(hhmm || "")) return null;
  const [h, m] = hhmm.split(":").map(Number);
  const guess = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h, m);
  const zone = isValidTimeZone(timeZone) ? timeZone : "UTC";
  // Two passes handle DST transitions correctly
  let utc = guess - tzOffset(new Date(guess), zone);
  utc = guess - tzOffset(new Date(utc), zone);
  return new Date(utc);
}
