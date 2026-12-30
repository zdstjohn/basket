-- Family cookbook: a meal read from photos of a recipe card or a cookbook page keeps those photos, who it is from,
-- and the note written on it. The photos live in the private meal-photos bucket, under the household's own folder,
-- so its existing policies cover them. meals already grants insert/update to authenticated at table level (0001).
-- Adds columns only: older code keeps working before and after it runs.
alter table public.meals
  add column if not exists recipe_from text,
  add column if not exists card_note text,
  add column if not exists card_paths text[] not null default '{}';

alter table public.meals
  drop constraint if exists meals_recipe_from_check,
  drop constraint if exists meals_card_note_check,
  drop constraint if exists meals_card_paths_check,
  add constraint meals_recipe_from_check check (recipe_from is null or length(recipe_from) between 1 and 60),
  add constraint meals_card_note_check check (card_note is null or length(card_note) between 1 and 500),
  add constraint meals_card_paths_check
    check (cardinality(card_paths) <= 4 and array_position(card_paths, null) is null and length(array_to_string(card_paths, '')) <= 800);
