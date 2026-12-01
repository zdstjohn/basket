// @vitest-environment jsdom
import { act, type ReactElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UseUpLine } from "@/components/use-up/UseUpLine";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

let host: HTMLDivElement;
let root: Root;
const render = (el: ReactElement) => act(() => root.render(el));

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("UseUpLine", () => {
  it("renders nothing while the list has not loaded", () => {
    render(<UseUpLine foods={null} />);
    expect(host.innerHTML).toBe("");
  });

  it("with no foods, asks and links to Use it up", () => {
    render(<UseUpLine foods={[]} />);
    const line = host.querySelector('[data-testid="use-up-line"]')!;
    expect(line.className).toContain("min-h-11");
    expect(line.querySelector("p")!.textContent).toBe("Something about to go bad?");
    const link = line.querySelector("a")!;
    expect(link.textContent).toBe("Use it up");
    expect(link.getAttribute("href")).toBe("/week/use-up");
    expect(link.hasAttribute("aria-label")).toBe(false);
    expect(link.className).toContain("min-h-11");
    expect(link.className).not.toMatch(/accent/);
  });

  it("with five foods, names two and the rest, and the link is named for what it changes", () => {
    render(<UseUpLine foods={["a", "b", "c", "d", "e"]} />);
    const line = host.querySelector('[data-testid="use-up-line"]')!;
    expect(line.querySelector("p")!.textContent).toBe("Using up: a, b and 3 more");
    const link = line.querySelector("a")!;
    expect(link.textContent).toBe("Change");
    expect(link.getAttribute("aria-label")).toBe("Change what you’re using up");
    expect(link.getAttribute("href")).toBe("/week/use-up");
  });
});
