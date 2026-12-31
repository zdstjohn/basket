/** What is on sale in a dinner, in a card's line: the first three foods. Pure: no database, no React. */
export function onSaleLine(foods: string[]): { strong: string; rest: string } | null {
  if (foods.length === 0) return null;
  return { strong: 'On sale:', rest: `${foods.slice(0, 3).join(', ')}${foods.length > 3 ? '…' : ''}` };
}
