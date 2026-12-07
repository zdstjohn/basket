import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The wording gate for allergy copy. Task 14 re-runs it.
const root = process.cwd();

function sourceFiles(dir: string): string[] {
  return readdirSync(join(root, dir)).flatMap((name) => {
    const rel = join(dir, name);
    const full = join(root, rel);
    if (statSync(full).isDirectory()) return sourceFiles(rel);
    return /\.tsx?$/.test(name) ? [rel] : [];
  });
}

const everywhere = ['app', 'components', 'lib'].flatMap(sourceFiles);
const strict = [
  'lib/domain/flags.ts',
  'lib/domain/families.ts',
  ...sourceFiles('components/flags'),
  'components/household/FoodChips.tsx',
  'components/PersonRow.tsx',
  'app/(app)/household/PersonEditor.tsx',
  // A leftovers night carries the cooking night's allergy warning.
  ...sourceFiles('components/leftovers'),
  'lib/week/leftover-copy.ts',
  'lib/domain/plan-words.ts',
  // Plan my week says nothing about allergies: it simply never offers those dinners.
  ...sourceFiles('components/plan'),
  // Use it up lists allergen dinners with their flags; its words never sound like a guarantee.
  'lib/use-up/match.ts',
  'lib/use-up/words.ts',
  'lib/use-up/add.ts',
  'lib/use-up/actions.ts',
  'lib/use-up/put-back.ts',
  ...sourceFiles('components/use-up'),
  // Store sales: a sale line never sounds like a guarantee about a food.
  'lib/domain/sales.ts',
  ...sourceFiles('lib/sales'),
  ...sourceFiles('components/sales'),
  // Cook mode adds no allergy copy of its own: it shows the meal's flags word for word.
  ...sourceFiles('lib/cook'),
  ...sourceFiles('components/cook'),
  // Usual breakfasts and lunchboxes: allergy lines name the pick and never sound like a guarantee.
  'lib/domain/basics.ts',
  'lib/domain/basic-picks.ts',
  'lib/week/basics-copy.ts',
  ...sourceFiles('components/basics'),
];
const read = (file: string): string => readFileSync(join(root, file), 'utf8');

describe('allergy wording', () => {
  it('finds the files it is meant to check', () => {
    expect(everywhere.length).toBeGreaterThan(50);
    expect(strict.length).toBeGreaterThanOrEqual(7);
    expect(strict).toEqual(
      expect.arrayContaining([
        'components/leftovers/LeftoverSheet.tsx', 'components/leftovers/NightPicker.tsx', 'lib/week/leftover-copy.ts', 'lib/sales/dinners.ts',
        'lib/sales/view.ts', 'lib/sales/cache.ts', 'components/sales/SalesLine.tsx', 'components/sales/useStoreSales.ts',
        'lib/week/basics-copy.ts', 'components/basics/PickFlagLines.tsx', 'components/basics/BasicEditor.tsx',
        'components/basics/PickChips.tsx', 'components/basics/BasicsCard.tsx', 'components/basics/SchoolDaysSheet.tsx', 'components/basics/OwnFoodForm.tsx',
      ]),
    );
  });
  it('never claims a recipe is free of an allergen, anywhere in the app', () => {
    const bad = everywhere.filter((f) => /nut-free|allergen-free|no allergens/i.test(read(f)));
    expect(bad).toEqual([]);
  });
  it('keeps the allergy files free of the words that sound like a guarantee, in code and comments', () => {
    const bad = strict.filter((f) => /\bsafe\b/i.test(read(f)) || /free of/i.test(read(f)));
    expect(bad).toEqual([]);
  });
});
