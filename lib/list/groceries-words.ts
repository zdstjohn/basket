import { someNames } from '@/lib/text/typography';

/** The Groceries line in Household: "Milk and eggs weekly, 10 always at home". */
export function groceriesLine(weekly: string[], atHome: number): string {
  const home = atHome > 0 ? `${atHome} always at home` : null;
  if (weekly.length === 0) return home ?? 'What you buy every week, and what you never need to';
  const said = someNames(weekly);
  return [`${said.charAt(0).toUpperCase()}${said.slice(1)} weekly`, home].filter(Boolean).join(', ');
}
