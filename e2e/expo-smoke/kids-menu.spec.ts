/**
 * The kids menu, while closed, is out of sight: not visible, said to be
 * collapsed by its button, and taking no room anywhere in the window, also
 * after the window changes shape. On the web a closed menu is not displayed
 * at all; one that is displayed but hidden still paints its panel over the
 * page.
 */
import { test, expect, Page } from "@playwright/test";
import { KIDS_STUDENT, KM, loginViaExpoUi } from "./fixtures";
import { expectInWindow } from "./layout";

const CLOSE = "បិទ"; // button.close, the name of the drawer's close layer

/** How many parts of the menu, seen or not, have a box inside the window. */
const partsInView = (page: Page) =>
  page.getByTestId("kids-menu").evaluate(
    (menu) =>
      [menu, ...Array.from(menu.querySelectorAll("*"))].filter((el) => {
        const box = el.getBoundingClientRect();
        return (
          box.width > 0 &&
          box.height > 0 &&
          box.right > 0 &&
          box.bottom > 0 &&
          box.left < window.innerWidth &&
          box.top < window.innerHeight
        );
      }).length
  );

async function expectClosed(page: Page) {
  await expect(page.getByTestId("kids-menu")).toBeHidden();
  await expect(page.getByTestId("menu-button")).toHaveAttribute(
    "aria-expanded",
    "false"
  );
  await expect.poll(() => partsInView(page)).toBe(0);
}

test.describe("expo web kids menu", () => {
  test.use({ viewport: { width: 768, height: 1024 } });

  test("closed, it is out of sight, also after the window changes shape", async ({
    page,
  }) => {
    await loginViaExpoUi(page, KIDS_STUDENT.username, KIDS_STUDENT.password);
    await expect(page.getByText(KM.subjectHeader, { exact: true })).toBeVisible();
    const button = page.getByTestId("menu-button");
    const menu = page.getByTestId("kids-menu");
    const closeLayer = page.getByRole("button", { name: CLOSE, exact: true });

    await expectClosed(page);
    await expect(closeLayer).toHaveCount(0);

    await button.click();
    await expect(button).toHaveAttribute("aria-expanded", "true");
    await expect(menu).toBeVisible();
    await expectInWindow(menu);

    // The layer beside the menu, which opens from the right.
    await closeLayer.click({ position: { x: 20, y: 200 } });
    await expectClosed(page);

    await page.setViewportSize({ width: 1024, height: 768 });
    // Let the drawer lay itself out again before looking.
    await page.waitForTimeout(1_000);
    await expectClosed(page);
  });
});
