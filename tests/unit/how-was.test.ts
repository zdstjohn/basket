import { describe, expect, it } from 'vitest';
import { howWas } from '@/lib/cook/how-was';

describe('asking how dinner was', () => {
  it.each([
    ['Lemon gnocchi with spinach', 'How was the Lemon gnocchi with spinach?'],
    ['Fish tacos', 'How were the Fish tacos?'],
    ['Fish tacos with lime crema', 'How were the Fish tacos with lime crema?'],
    ['Lemon couscous', 'How was the Lemon couscous?'],
    ['Grandma’s lasagna', 'How was Grandma’s lasagna?'],
    ['The best chili', 'How was The best chili?'],
  ])('%s', (name, asked) => expect(howWas(name)).toBe(asked));
});
