import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Where the push secrets may live (a grep, like sales-guard). */
const ROOT = process.cwd();
const SEND = 'lib/push/send.ts';
const CODE = /\.(?:ts|tsx|js|jsx|mjs|cjs)$/;

function walk(dir: string, out: string[]): void {
  if (!existsSync(join(ROOT, dir))) return;
  for (const name of readdirSync(join(ROOT, dir))) {
    if (name === 'node_modules' || name === '.next' || name.startsWith('.env')) continue;
    const rel = `${dir}/${name}`;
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
const holding = (files: string[], re: RegExp): string[] => files.filter((f) => re.test(text(f)));

const SHIPPED = filesIn('app', 'components', 'lib', 'public');

describe('the push guard', () => {
  it('sees the files it guards', () => {
    expect(SHIPPED).toContain(SEND);
    expect(SHIPPED).toContain('public/sw.js');
    expect(SHIPPED.length).toBeGreaterThan(50);
  });
  it('VAPID_PRIVATE_KEY and VAPID_SUBJECT appear only in lib/push/send.ts', () => {
    expect(holding(SHIPPED, /VAPID_PRIVATE_KEY|VAPID_SUBJECT/)).toEqual([SEND]);
  });
  it('send.ts starts with import server-only', () => {
    expect(text(SEND)).toMatch(/^(?:\s*\/\/[^\n]*\n|\s*\/\*[\s\S]*?\*\/)*\s*import ['"]server-only['"];/);
  });
  it('no "use client" file imports the sender, the run, or web-push', () => {
    const client = SHIPPED.filter((f) => /^\s*['"]use client['"]/.test(text(f)));
    expect(client.length).toBeGreaterThan(0);
    expect(holding(client, /['"](?:@\/lib\/push\/send|@\/lib\/reminders\/run|web-push)['"]/)).toEqual([]);
  });
  it('public/*.js contains no VAPID', () => {
    expect(holding(SHIPPED.filter((f) => f.startsWith('public/')), /VAPID/i)).toEqual([]);
  });
});
