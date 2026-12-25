/**
 * Layout checks by bounding box, shared by the specs that care where things
 * are and not how they look.
 */
import { Locator, expect } from "@playwright/test";

/**
 * Every element the locator finds (at least one) lies inside the window from
 * left to right. With `vertical`, from top to bottom too: for things that are
 * held on screen, such as a counter or a footer button.
 */
export async function expectInWindow(
  target: Locator,
  { vertical = false }: { vertical?: boolean } = {}
): Promise<void> {
  await expect(target.first()).toBeVisible();
  const size = target.page().viewportSize();
  expect(size).not.toBeNull();
  // Polled: a screen that is still sliding in is off to one side for a moment.
  await expect
    .poll(async () => {
      const outside: string[] = [];
      for (const el of await target.all()) {
        const box = await el.boundingBox();
        const name = (await el.innerText()).replace(/\n/g, " ").slice(0, 40);
        const fits =
          !!box &&
          box.width > 0 &&
          box.x >= -0.5 &&
          box.x + box.width <= size!.width + 0.5 &&
          (!vertical ||
            (box.y >= -0.5 && box.y + box.height <= size!.height + 0.5));
        if (!fits) outside.push(`${name} ${JSON.stringify(box)}`);
      }
      return outside;
    })
    .toEqual([]);
}

/** No two of these overlap. One pixel of shared edge is rounding, not overlap. */
export async function expectNoOverlap(targets: Locator[]): Promise<void> {
  const boxes: { name: string; x: number; y: number; width: number; height: number }[] = [];
  for (const target of targets) {
    await expect(target).toBeVisible();
    const box = await target.boundingBox();
    expect(box).not.toBeNull();
    boxes.push({ name: (await target.innerText()).replace(/\n/g, " "), ...box! });
  }
  const overlaps: string[] = [];
  boxes.forEach((a, i) =>
    boxes.slice(i + 1).forEach((b) => {
      const x = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
      const y = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
      if (x > 1 && y > 1) overlaps.push(`"${a.name}" over "${b.name}"`);
    })
  );
  expect(overlaps).toEqual([]);
}
