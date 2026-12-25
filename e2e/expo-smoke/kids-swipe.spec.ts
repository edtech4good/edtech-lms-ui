/**
 * A sideways swipe does not move a kids page on a touch phone, whether the
 * menu has never been opened, is open, or has been closed again (a menu
 * parked off screen makes the page wider than the window).
 */
import { test, expect, Page } from "@playwright/test";
import { KIDS_STUDENT, KM, loginViaExpoUi } from "./fixtures";

const CLOSE = "បិទ"; // button.close, the name of the drawer's close layer

// A phone that pans: the phone project has neither isMobile nor touch.
test.use({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
});

async function swipeLeft(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: string, touchPoints: { x: number; y: number }[]) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints } as any);
  await send("touchStart", [{ x: 370, y: 700 }]);
  for (let x = 350; x >= 30; x -= 20) {
    await send("touchMove", [{ x, y: 700 }]);
    await page.waitForTimeout(14);
  }
  await send("touchEnd", []);
  await cdp.detach();
  // Let any panning come to rest before measuring.
  await page.waitForTimeout(700);
}

async function expectUnmoved(page: Page, when: string) {
  await swipeLeft(page);
  const at = await page.evaluate(() => ({
    moved: Math.round(visualViewport!.pageLeft),
    wider: Math.max(document.documentElement.scrollWidth, window.innerWidth),
  }));
  expect(at, when).toEqual({ moved: 0, wider: 390 });
}

test("expo web kids phone: a sideways swipe does not move the page", async ({
  page,
}) => {
  await loginViaExpoUi(page, KIDS_STUDENT.username, KIDS_STUDENT.password);
  await expect(page.getByText(KM.subjectHeader, { exact: true })).toBeVisible();
  const button = page.getByTestId("menu-button");

  await expectUnmoved(page, "before the menu was ever opened");

  await button.tap();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await expectUnmoved(page, "with the menu open");

  // The layer beside the menu, which opens from the right.
  await page
    .getByRole("button", { name: CLOSE, exact: true })
    .tap({ position: { x: 20, y: 200 } });
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expectUnmoved(page, "after closing the menu");
});
