// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
function render(ui: React.ReactElement) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(ui));
  return { container: host };
}
function cleanup() {
  if (root) act(() => root.unmount());
  document.body.innerHTML = '';
}
const nameOf = (el: Element) => (el.getAttribute('aria-label') ?? el.textContent ?? '').trim();
const all = (role: 'button' | 'link', name: string | RegExp) =>
  [...document.querySelectorAll(role === 'button' ? 'button' : 'a[href]')].filter((el) =>
    typeof name === 'string' ? nameOf(el) === name : name.test(nameOf(el)),
  );
const screen = {
  getByRole(role: 'button' | 'link' | 'textbox', o?: { name: string | RegExp }): HTMLElement {
    if (role === 'textbox') return document.querySelector('textarea') as HTMLElement;
    const found = all(role, o!.name);
    if (found.length !== 1) throw new Error(`expected one ${role} ${String(o!.name)}, found ${found.length}`);
    return found[0] as HTMLElement;
  },
  queryByRole: (role: 'button' | 'link', o: { name: string | RegExp }) => (all(role, o.name)[0] as HTMLElement) ?? null,
  getByText(t: string) {
    if (!document.body.textContent?.includes(t)) throw new Error(`no text: ${t}`);
    return true;
  },
  queryByText: (t: string) => (document.body.textContent?.includes(t) ? true : null),
  async findByText(t: string) {
    await waitFor(() => screen.getByText(t));
    return true;
  },
  async findByTestId(id: string) {
    let el: HTMLElement | null = null;
    await waitFor(() => {
      el = document.querySelector(`[data-testid="${id}"]`);
      if (!el) throw new Error(`no ${id}`);
    });
    return el!;
  },
  async findAllByRole(role: 'button' | 'link', o: { name: string | RegExp }) {
    await waitFor(() => {
      if (all(role, o.name).length === 0) throw new Error(`no ${String(o.name)}`);
    });
    return all(role, o.name) as HTMLElement[];
  },
};
async function waitFor(check: () => unknown) {
  for (let i = 0; i < 50; i++) {
    try {
      check();
      return;
    } catch {
      await act(async () => new Promise((r) => setTimeout(r, 10)));
    }
  }
  check();
}
const fireEvent = {
  click: (el: Element) => act(() => (el as HTMLElement).click()),
  change(el: Element, e: { target: { value: string } }) {
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    act(() => {
      set.call(el, e.target.value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
  },
};
import type { MealRow } from '@/lib/db/rows';
import { familyOfFive } from '@/lib/fixtures/household';

const suggestMeals = vi.fn();
const getMeals = vi.fn();
const speechSupported = vi.fn();
const listen = vi.fn();
vi.mock('@/components/suggest/api', () => ({ suggestMeals: (...a: unknown[]) => suggestMeals(...a) }));
vi.mock('@/lib/db/client', () => ({ createBrowserClient: () => ({}) }));
vi.mock('@/lib/db/queries/meals', async (orig) => ({
  ...(await orig<typeof import('@/lib/db/queries/meals')>()),
  getMeals: (...a: unknown[]) => getMeals(...a),
  mealPhotoSrcs: async () => ({}),
}));
vi.mock('@/lib/suggest/listen', () => ({
  speechSupported: () => speechSupported(),
  listen: (...a: unknown[]) => listen(...a),
}));

import { TalkSheet } from '@/components/suggest/TalkSheet';
import { FlagLines, flagsOf } from '@/components/flags/FlagLines';
import { ApiFailure } from '@/components/add-meal/api';
import { toMeal } from '@/lib/db/queries/meals';

const F1 = '11111111-1111-4111-8111-111111111111';
const row = (over: Partial<MealRow> = {}): MealRow =>
  ({
    id: F1, household_id: 'h1', name: 'Satay noodles', base_servings: 4,
    ingredients: [{ canonical: 'peanuts', amount: 1, unit: 'cup', role: 'other' }],
    veg_swap: null, everyone_vegetarian: false, is_favorite: true, person_changes: [], photo_path: null, photo_url: null,
    ...over,
  }) as unknown as MealRow;
const allergic = [{ ...familyOfFive[0], allergies: ['peanuts'] }, ...familyOfFive.slice(1)];
const fajitas = { kind: 'new', title: 'Sheet-pan chicken fajitas', why: 'Quick.' };

function open(props: Partial<React.ComponentProps<typeof TalkSheet>> = {}) {
  const onPutFavorite = vi.fn(async () => {});
  render(
    <TalkSheet people={allergic} night="tue" onPutFavorite={onPutFavorite} onClose={() => {}} {...props} />,
  );
  return { onPutFavorite };
}
async function ask(text: string) {
  fireEvent.change(screen.getByRole('textbox'), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
  await act(async () => new Promise((r) => setTimeout(r, 0)));
}

beforeEach(() => {
  const proto = HTMLDialogElement.prototype as unknown as { showModal: () => void; close: () => void };
  proto.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  proto.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  vi.clearAllMocks();
  localStorage.clear();
  speechSupported.mockReturnValue(true);
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
  getMeals.mockResolvedValue([row()]);
  suggestMeals.mockResolvedValue({ ideas: [{ kind: 'favorite', mealId: F1, why: 'A favorite.' }, fajitas] });
});
afterEach(cleanup);

describe('TalkSheet', () => {
  it('shows the allergy line on a favorite the model liked', async () => {
    open();
    await ask('something quick');
    const card = await screen.findByTestId(`idea-${F1}`);
    const probe = document.createElement('div');
    const r2 = createRoot(probe);
    act(() => r2.render(<FlagLines flags={flagsOf(toMeal(row()), allergic)} people={allergic} />));
    expect(probe.textContent).toBeTruthy();
    expect(card.textContent).toContain(probe.textContent!);
    act(() => r2.unmount());
  });

  it('says no ideas fit when the guard left none', async () => {
    suggestMeals.mockResolvedValue({ ideas: [] });
    open();
    await ask('x');
    expect(await screen.findByText('No ideas fit that. Try saying it another way.')).toBeTruthy();
  });

  it.each(['cap', 'slow', 'busy', 'source_limit'] as const)('a refused gate (%s) shows its line', async (kind) => {
    suggestMeals.mockRejectedValue(new ApiFailure(kind));
    open();
    await ask('x');
    expect(await screen.findByText('Basket can’t suggest more today.')).toBeTruthy();
  });

  it('any other failure says try again', async () => {
    suggestMeals.mockRejectedValue(new ApiFailure('other'));
    open();
    await ask('x');
    expect(await screen.findByText('Couldn’t get ideas. Try again.')).toBeTruthy();
  });

  it('offline sends nothing', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    open();
    await ask('x');
    expect(await screen.findByText('Ideas need a connection.')).toBeTruthy();
    expect(suggestMeals).not.toHaveBeenCalled();
  });

  it('no speech support: the mic focuses the text box and says to use the keyboard mic', async () => {
    speechSupported.mockReturnValue(false);
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Talk to Basket' }));
    expect(screen.getByText('Use the microphone on your keyboard to talk.')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('textbox'));
    expect(listen).not.toHaveBeenCalled();
  });

  it('talking fills the box; the mic reads Stop listening until it ends', () => {
    let opts: { onText: (t: string) => void; onEnd: (w: 'done' | 'unsupported') => void } | undefined;
    listen.mockImplementation((o) => {
      opts = o;
      return () => {};
    });
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Talk to Basket' }));
    const stop = screen.getByRole('button', { name: 'Stop listening' });
    // The words already say what a tap does, so no pressed state on top of them; and it is announced.
    expect(stop.getAttribute('aria-pressed')).toBeNull();
    expect(document.querySelector('[role="status"]')?.textContent).toBe('Listening…');
    // Same height and width as at rest: nothing jumps when it starts.
    expect(stop.className).toContain('min-h-[46px]');
    expect(stop.className).not.toMatch(/w-full|min-h-13/);
    act(() => opts!.onText('something quick'));
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('something quick');
    act(() => opts!.onEnd('unsupported'));
    expect(screen.getByRole('button', { name: 'Talk to Basket' })).toBeTruthy();
    expect(screen.getByText('Use the microphone on your keyboard to talk.')).toBeTruthy();
  });

  it('the button names the night, and a new idea links to Add a dinner searching its title', async () => {
    getMeals.mockResolvedValue([row({ name: 'Bean tacos', ingredients: [{ canonical: 'black beans', amount: 1, unit: 'can', role: 'other' }] as never })]);
    const { onPutFavorite } = open();
    await ask('x');
    const buttons = await screen.findAllByRole('button', { name: 'Put on Tuesday' });
    expect(buttons).toHaveLength(1);
    const link = screen.getByRole('link', { name: 'Put on Tuesday' });
    expect(link.getAttribute('href')).toBe('/week/add?day=tue&slot=dinner&q=Sheet-pan%20chicken%20fajitas&run=1');
    fireEvent.click(buttons[0]);
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    expect(onPutFavorite).toHaveBeenCalledWith(F1, 'tue');
  });

  // Review C1 (Dec 19): Put on must ask first for an allergen dinner, like every other way of adding a favorite.
  it('an allergen favorite asks first: Pick a different dinner keeps it off, Put on anyway puts it on', async () => {
    const { onPutFavorite } = open();
    await ask('x');
    const put = (await screen.findAllByRole('button', { name: /^Put on Tuesday, / }))[0];
    expect(nameOf(put)).toContain('peanut'); // the allergy is in the button's name, as on Favorites
    fireEvent.click(put);
    fireEvent.click(screen.getByRole('button', { name: 'Pick a different dinner' }));
    expect(onPutFavorite).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Put on Tuesday anyway' })).toBeNull();
    fireEvent.click(put);
    fireEvent.click(screen.getByRole('button', { name: 'Put on Tuesday anyway' }));
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    expect(onPutFavorite).toHaveBeenCalledWith(F1, 'tue');
  });

  // Review I1: before the family has loaded, allergies can't be checked, so a favorite can't be put on.
  it('with the family not loaded yet, a favorite has no Put on button', async () => {
    open({ people: null });
    await ask('x');
    await screen.findByTestId(`idea-${F1}`);
    expect(screen.queryByRole('button', { name: /^Put on/ })).toBeNull();
  });

  // Review I3: one put at a time, and a failure says so.
  it('Put on is busy until it finishes: a second tap does nothing', async () => {
    getMeals.mockResolvedValue([row({ name: 'Bean tacos', ingredients: [] as never })]);
    let finish!: () => void;
    const onPutFavorite = vi.fn(() => new Promise<void>((r) => (finish = r)));
    open({ onPutFavorite });
    await ask('x');
    const put = (await screen.findAllByRole('button', { name: 'Put on Tuesday' }))[0];
    fireEvent.click(put);
    fireEvent.click(put);
    expect(onPutFavorite).toHaveBeenCalledTimes(1);
    expect((put as HTMLButtonElement).disabled).toBe(true);
    await act(async () => finish());
  });

  it('a failed Put on says so and can be tried again', async () => {
    getMeals.mockResolvedValue([row({ name: 'Bean tacos', ingredients: [] as never })]);
    const onPutFavorite = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined);
    open({ onPutFavorite });
    await ask('x');
    const put = (await screen.findAllByRole('button', { name: 'Put on Tuesday' }))[0];
    fireEvent.click(put);
    expect(await screen.findByText('We couldn’t add that. Try again.')).toBeTruthy();
    expect((put as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(put);
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    expect(onPutFavorite).toHaveBeenCalledTimes(2);
  });

  // Review I2: on Add a dinner the screen searches the title itself.
  it('with onNewIdea, a new idea is a button that hands over its title', async () => {
    const onNewIdea = vi.fn();
    open({ onNewIdea });
    await ask('x');
    const card = await screen.findByTestId('idea-new');
    expect(card.querySelector('a')).toBeNull();
    fireEvent.click(card.querySelector('button')!);
    expect(onNewIdea).toHaveBeenCalledWith('Sheet-pan chicken fajitas');
  });

  // Review I4: words heard after Ask was tapped don't come back into the box.
  it('Ask while listening: late words do not refill the box', async () => {
    let opts: { onText: (t: string) => void; onEnd: (w: 'done' | 'unsupported') => void } | undefined;
    listen.mockImplementation((o) => {
      opts = o;
      return () => {};
    });
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Talk to Basket' }));
    act(() => opts!.onText('something quick'));
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    act(() => opts!.onText('something quick with chicken'));
    act(() => opts!.onEnd('done'));
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('');
    expect(suggestMeals).toHaveBeenCalledWith(['something quick'], null);
  });

  it('no open night: no Put on button, and the no-open-night line', async () => {
    open({ night: null });
    await ask('x');
    expect(await screen.findByText('Every night this week has a dinner.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Put on/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /^Put on/ })).toBeNull();
  });

  it('a sixth ask starts fresh', async () => {
    open();
    for (const a of ['1', '2', '3', '4', '5', 'six']) await ask(a);
    expect(suggestMeals).toHaveBeenLastCalledWith(['six'], null);
    expect(suggestMeals.mock.calls[4][0]).toEqual(['1', '2', '3', '4', '5']);
  });

  it('shows the no-recording note the first time only', () => {
    open();
    expect(screen.getByText('Basket never records your voice. Your browser turns it into text.')).toBeTruthy();
    cleanup();
    open();
    expect(screen.queryByText('Basket never records your voice. Your browser turns it into text.')).toBeNull();
  });
});
