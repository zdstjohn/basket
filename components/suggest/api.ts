import { post } from "@/components/add-meal/api";
import type { Idea } from "@/lib/suggest/ideas";

/** Talk to Basket: the session's asks (oldest first) in, up to 5 dinner ideas out. Throws ApiFailure. */
export const suggestMeals = (asks: string[]) => post<{ ideas: Idea[] }>("/api/meals/suggest", { asks });
