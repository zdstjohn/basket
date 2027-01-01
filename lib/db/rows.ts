import type { Database } from "./types";

type Row<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Row"];

export type Household = Row<"households">;
export type Week = Row<"weeks">;
export type WeekMeal = Row<"week_meals">;
export type MealRow = Row<"meals">;
export type PersonRow = Row<"people">;
export type CartSendRow = Row<"cart_sends">;
export type KrogerMatchRow = Row<"kroger_matches">;
export type VerdictRow = Row<"meal_verdicts">;
export type AddedRow = Row<"week_added">;
export type UseUpRow = Row<"week_use_up">;
export type PushSubscriptionRow = Row<"push_subscriptions">;
export type ReminderPrefsRow = Row<"reminder_prefs">;
export type BasicRow = Row<"basics">;
export type SideRow = Row<"week_sides">;
