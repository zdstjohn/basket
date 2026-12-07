import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Who may call what on the cron path (family phase d). A grep, like design-guard: it fails the build when a token
 * function, the anon client or a secret helper shows up anywhere it could be called from, or bundled for, the phone.
 */

const ROOT = process.cwd();
const BASKET_ROUTE = 'app/api/cron/basket/route.ts';
const REMINDERS_ROUTE = 'app/api/cron/reminders/route.ts';
const RUN = 'lib/reminders/run.ts';
const REFRESH = 'lib/sales/refresh.ts';
const ANON = 'lib/db/anon.ts';
const SELF = 'tests/unit/sales-guard.test.ts';
const TYPES = 'lib/db/types.ts';

const CODE = /\.(?:ts|tsx|js|jsx|mjs|cjs|sql|sh|ya?ml|json)$/;
const SKIP_DIRS = new Set(['node_modules', '.next', '.git', 'playwright-report', 'test-results', 'coverage']);

function walk(dir: string, out: string[]): void {
  if (!existsSync(join(ROOT, dir))) return;
  for (const name of readdirSync(join(ROOT, dir))) {
    if (SKIP_DIRS.has(name) || name.startsWith('.env')) continue;
    const rel = dir === '.' ? name : `${dir}/${name}`;
    if (statSync(join(ROOT, rel)).isDirectory()) walk(rel, out);
    else if (CODE.test(name)) out.push(rel);
  }
}

const filesIn = (...dirs: string[]): string[] => {
  const out: string[] = [];
  for (const d of dirs) walk(d, out);
  return out.sort();
};

const text = (f: string): string => readFileSync(join(ROOT, f), 'utf8');

/** app/, components/ and lib/, without the generated database types. */
const APP = filesIn('app', 'components', 'lib').filter((f) => f !== TYPES);

/** Every code file in the repo that ships or runs: not docs, not dependencies, never an env file. */
function everyCodeFile(): string[] {
  const top = readdirSync(ROOT).filter(
    (n) => !n.startsWith('.env') && !SKIP_DIRS.has(n) && n !== 'docs' && n !== '.superpowers',
  );
  const out: string[] = [];
  for (const n of top) {
    if (statSync(join(ROOT, n)).isDirectory()) walk(n, out);
    else if (CODE.test(n) && n !== 'package-lock.json') out.push(n);
  }
  return out.sort();
}

const holding = (files: string[], re: RegExp): string[] => files.filter((f) => re.test(text(f)));

const IMPORTS_ANON = /(?:from\s+|import\s*\(\s*|import\s+)['"](?:@\/lib\/db\/anon|[./]+(?:db\/)?anon)['"]/;
const IMPORTS_REFRESH = /(?:from\s+|import\s*\(\s*|import\s+)['"](?:@\/lib\/sales\/refresh|[./]+(?:sales\/)?refresh)['"]/;
const SERVER_ONLY_FIRST = /^(?:\s*\/\/[^\n]*\n|\s*\/\*[\s\S]*?\*\/)*\s*import ['"]server-only['"];/;

describe('the cron path guard', () => {
  it('sees the files it guards (not an empty grep)', () => {
    expect(APP).toContain(BASKET_ROUTE);
    expect(APP).toContain(REMINDERS_ROUTE);
    expect(APP).toContain(RUN);
    expect(APP).toContain(REFRESH);
    expect(APP).toContain(ANON);
    expect(APP.length).toBeGreaterThan(50);
  });

  it('only the cron route claims a token (cron_ok)', () => {
    expect(holding(APP, /\bcron_ok\b/)).toEqual([BASKET_ROUTE, REMINDERS_ROUTE]);
  });

  it('only lib/sales/refresh.ts calls basket_due, basket_spend or basket_write', () => {
    expect(holding(APP, /\bbasket_(?:due|spend|write)\b/)).toEqual([REFRESH]);
    for (const fn of ['basket_due', 'basket_spend', 'basket_write']) expect(text(REFRESH)).toContain(`'${fn}'`);
  });

  it('only the cron route imports the anon client', () => {
    expect(holding(APP, IMPORTS_ANON)).toEqual([BASKET_ROUTE, REMINDERS_ROUTE]);
  });

  it('only lib/reminders/run.ts calls reminders_material, reminders_claim or reminders_report', () => {
    expect(holding(APP, /['"`]reminders_(?:material|claim|report)['"`]/)).toEqual([RUN]);
    for (const fn of ['reminders_material', 'reminders_claim', 'reminders_report']) expect(text(RUN)).toContain(`'${fn}'`);
  });

  it('only the cron route imports the basket check', () => {
    expect(holding(APP, IMPORTS_REFRESH)).toEqual([BASKET_ROUTE]);
  });

  it('the anon client and the basket check are server-only, so the phone bundle can never hold them', () => {
    expect(text(ANON)).toMatch(SERVER_ONLY_FIRST);
    expect(text(REFRESH)).toMatch(SERVER_ONLY_FIRST);
  });

  it('no client component imports the anon client, the basket check, or Kroger’s token or HTTP helpers', () => {
    const client = APP.filter((f) => /^\s*['"]use client['"]/.test(text(f)));
    expect(client.length).toBeGreaterThan(0);
    const secretish = /['"](?:@\/lib\/db\/anon|@\/lib\/sales\/refresh|@\/lib\/push\/send|@\/lib\/reminders\/run|@\/lib\/kroger\/(?:token|http|vault|oauth))['"]/;
    expect(holding(client, secretish)).toEqual([]);
  });

  it('test_cron_token appears only in e2e/, the seed, its pgTAP guard, the generated types and this test', () => {
    const allowed = (f: string) =>
      f.startsWith('e2e/') || f === 'supabase/seed.sql' || f.startsWith('supabase/tests/') || f === TYPES || f === SELF;
    const found = holding(everyCodeFile(), /\btest_cron_token\b/);
    expect(found).toContain('supabase/seed.sql');
    expect(found.filter((f) => !allowed(f))).toEqual([]);
  });

  it('nothing under app/, components/ or lib/ names a cron secret or the service role', () => {
    expect(holding(APP, /CRON_SECRET/i)).toEqual([]);
    expect(holding(APP, /service_role/i)).toEqual([]);
  });
});
