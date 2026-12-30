import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// zod is 52 KB on the wire. One import in a file every screen reads had it sent with all of them (Dec 2026).
const ROOT = process.cwd();
const file = (p: string): string | null => {
  for (const end of ['.ts', '.tsx', '/index.ts', '/index.tsx']) if (existsSync(p + end) && statSync(p + end).isFile()) return p + end;
  return null;
};

/** What a file imports once types are gone. */
function imports(f: string): string[] {
  const source = ts.createSourceFile(f, readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, false, f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  return source.statements.flatMap((n) => {
    if (ts.isExportDeclaration(n)) return n.moduleSpecifier && !n.isTypeOnly ? [(n.moduleSpecifier as ts.StringLiteral).text] : [];
    if (!ts.isImportDeclaration(n) || n.importClause?.isTypeOnly) return [];
    const named = n.importClause?.namedBindings;
    const onlyTypes = !n.importClause?.name && named && ts.isNamedImports(named) && named.elements.length > 0 && named.elements.every((e) => e.isTypeOnly);
    return onlyTypes ? [] : [(n.moduleSpecifier as ts.StringLiteral).text];
  });
}

function wayTo(target: string, entry: string): string[] | null {
  const seen = new Set<string>();
  const queue: string[][] = [[path.join(ROOT, entry)]];
  while (queue.length > 0) {
    const way = queue.shift()!;
    const f = way[way.length - 1];
    if (seen.has(f)) continue;
    seen.add(f);
    for (const spec of imports(f)) {
      if (spec === target) return [...way.map((p) => path.relative(ROOT, p)), target];
      const next = spec.startsWith('@/') ? file(path.join(ROOT, spec.slice(2))) : spec.startsWith('.') ? file(path.join(path.dirname(f), spec)) : null;
      if (next) queue.push([...way, next]);
    }
  }
  return null;
}

describe('the four tabs and cooking', () => {
  it.each([
    'components/WeekScreen.tsx', 'components/FavoritesScreen.tsx', 'components/ListScreen.tsx', 'app/(app)/household/HouseholdScreen.tsx',
    'components/cook/CookScreen.tsx', 'components/ReviewScreen.tsx', 'components/RegisterServiceWorker.tsx',
  ])('%s does not send zod to the phone', (entry) => {
    expect(wayTo('zod', entry)).toBeNull();
  });
});
