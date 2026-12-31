/** Endings of a dish's name that are not the dish: "tacos with lime crema". */
const TAIL = /\s(?:with|and|in|on|over|from|for)\s.*$/i;

/** "How was the lemon gnocchi?", "How were the fish tacos?", "How was Grandma’s lasagna?" */
export function howWas(name: string): string {
  const dish = name.trim();
  const head = dish.replace(/\s*[(,].*$/, '').replace(TAIL, '');
  const last = head.split(/\s+/).pop() ?? '';
  // "Asparagus", "couscous", "molasses"... only a plain -s is more than one.
  const many = /[^sui]s$/i.test(last);
  const owned = /^\S+[’']s?\s/.test(dish) || /^(?:the|my|our)\s/i.test(dish);
  return `How ${many ? 'were' : 'was'} ${owned ? '' : 'the '}${dish}?`;
}
