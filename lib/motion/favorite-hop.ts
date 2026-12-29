import { boxOf, hop, ink, pictureIn, seen, tabFor } from "./moves";
import { tick } from "./haptics";

/** A favorite that is now on the week: its photo hops to the Week tab, and its button's new check draws itself. */
export function hopToWeek(mealId: string): void {
  const button = document.querySelector(`[data-add="${CSS.escape(mealId)}"]`);
  // The check is drawn once React has swapped it in.
  requestAnimationFrame(() => ink(button?.querySelector("svg")));
  const photo = button?.closest('[data-testid="favorite-row"]')?.querySelector("[data-photo-state]") ?? document.querySelector('[data-split] [data-photo-state]');
  const src = pictureIn(photo);
  const tab = tabFor("/week");
  if (!photo || !src || !tab || !seen(photo)) return;
  // The leading photo fills the top of the page: a copy the size of a row's hops from its middle.
  const at = boxOf(photo);
  const w = Math.min(at.w, 118);
  const h = Math.min(at.h, 88);
  void hop(src, { x: at.x + (at.w - w) / 2, y: at.y + (at.h - h) / 2, w, h }, tab).then(() => tick());
}
