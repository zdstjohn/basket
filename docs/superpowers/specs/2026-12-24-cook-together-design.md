# Cook it all together: sides, and one timeline

Asked for 2026-12-23, mockups approved 2026-12-24 (Pacific evening of the 23rd).

## Why
A night held one recipe, and cook mode walked through one recipe. The hard part of dinner is getting the main and the sides to the table at once.

## What it does
- A dinner's page has **On the side**: up to three sides, each a saved meal or one of three quick ones (garlic bread, green salad, steamed rice). Their food goes on the shopping list at the household's usual amount.
- **Start cooking** on a night with sides opens one timeline that ends at the household's dinner time. Change time moves tonight only.
- Cooking goes step by step across the dishes, in the order the clock wants. A step that cooks on its own starts its timer on Next step.
- Running late moves what is left, and dinner. What is already in the oven comes out when it is done, not later.
- A night with no sides cooks exactly as before.

## Approaches
1. **A side is its own row (`week_sides`) that points at the night (picked).** Everything that reads "the night's dinner" stays true: planner, leftovers, reminders, verdicts.
2. More rows in `week_meals`, one per dish. Every reader assumes one row per night and slot; each would need changing.
3. A list of meal ids on `week_meals`. No foreign keys, so a side could point at another household's meal.

## Timing
- Times come from the steps' own words (`findTimes`). Baking, simmering, resting and the like run on their own; frying, stirring and "per side" hold the cook.
- What is left of the recipe's total time is spread over the steps by length. That part is an estimate, and the screen says so.
- One cook: hands-on parts never overlap. The planner works back from dinner, tries a fixed set of orders, and keeps the one that leaves the least waiting after an oven or a pot. Same input, same plan.
- Two oven dishes at different heats are pointed out, not solved.

## Limits, on purpose
- Doubling a dinner doubles the main, not its sides.
- "To do ahead" reminders read the main only.
- Quick sides and recipes saved as sides are never planned as a dinner (`meals.is_side`).
- Changing the night's dinner keeps its sides; they are on its page to take off.
