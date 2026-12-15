/**
 * Prep-reminder notifications are configured: the public notification key is set (it is built into the page).
 * Until the owner gives a contact email and the keys are set, Basket ships with them switched off: the Reminders
 * section on Household stays hidden, the phone never asks to subscribe, and the reminders job sends nothing.
 */
export function pushConfigured(publicKey: string | undefined = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY): boolean {
  return typeof publicKey === "string" && publicKey.trim().length > 0;
}
