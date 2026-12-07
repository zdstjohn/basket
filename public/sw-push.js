// What a push shows, and where a tap goes. Kept apart from sw.js so it can be tested; nothing here is secret.
const PUSH_FALLBACK_BODY = "Open Basket to see what’s next.";
const PUSH_FALLBACK_PATH = "/week";

// Always returns something to show, even when the data is missing or unreadable.
function notificationFrom(data) {
  const n = data && typeof data === "object" && data.notification && typeof data.notification === "object" ? data.notification : null;
  const str = (v) => (typeof v === "string" && v ? v : undefined);
  const title = n && str(n.title);
  const body = n && str(n.body);
  const tag = n && str(n.tag);
  const navigate = n && str(n.navigate);
  const options = {
    body: body || PUSH_FALLBACK_BODY,
    data: { url: navigate || PUSH_FALLBACK_PATH },
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
  };
  if (tag) options.tag = tag;
  return { title: title || "Basket", options };
}

// The url when it is on our own origin, else the week page.
function openTarget(url, origin) {
  const fallback = origin + PUSH_FALLBACK_PATH;
  if (typeof url !== "string" || !url) return fallback;
  try {
    const u = new URL(url, origin);
    return u.origin === origin ? u.href : fallback;
  } catch {
    return fallback;
  }
}
if (typeof self !== "undefined") Object.assign(self, { notificationFrom, openTarget });
if (typeof module !== "undefined") module.exports = { notificationFrom, openTarget };
