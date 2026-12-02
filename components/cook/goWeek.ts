/**
 * Leaves Cook mode for the week. With signal that is /week; with none, the shopping list when the phone has kept it,
 * and otherwise nowhere: the screen stays and says so.
 */
export async function goWeek(): Promise<"left" | "offline"> {
  if (navigator.onLine !== false) {
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full navigation, so the worker sees it
    location.assign("/week");
    return "left";
  }
  try {
    if (typeof caches !== "undefined" && (await caches.match("/list"))) {
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full navigation, so the worker sees it
      location.assign("/list");
      return "left";
    }
  } catch {
    // No cache to ask: stay.
  }
  return "offline";
}
