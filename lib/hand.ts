/** The Buttons setting: which hand holds the phone. Stored per device, like the look. Back sits on that hand's side. */
export type Hand = "right" | "left";

export const HAND_KEY = "basket:hand";

/**
 * Sets <html data-hand> from the stored hand; anything but "left" is right. globals.css (.bk-hands) does the rest, so the
 * buttons are on their side at the first paint. Serialized into an inline script: no imports, no closures, no helpers.
 */
export function bootHand(key: string): void {
  let hand = "right";
  try {
    if (window.localStorage.getItem(key) === "left") hand = "left";
  } catch {
    // Storage is blocked: right.
  }
  document.documentElement.setAttribute("data-hand", hand);
}

export const HAND_BOOT_SCRIPT = `(${bootHand})(${JSON.stringify(HAND_KEY)})`;

/** The hand in use: what the page itself carries, so it holds even where the device would not store it. */
export function readHand(): Hand {
  return document.documentElement.getAttribute("data-hand") === "left" ? "left" : "right";
}

export function chooseHand(hand: Hand): void {
  try {
    window.localStorage.setItem(HAND_KEY, hand);
  } catch {
    // It still applies until the page closes.
  }
  document.documentElement.setAttribute("data-hand", hand);
}

/** Calls back when the hand changes, here or (through ClientBoot) in another tab. */
export function watchHand(onChange: () => void): () => void {
  const watch = new MutationObserver(onChange);
  watch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-hand"] });
  return () => watch.disconnect();
}
