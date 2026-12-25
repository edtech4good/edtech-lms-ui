/**
 * Phone offline banner: each learner screen carries an OfflineBannerFrame
 * directly under its header, in both designs. Only meaningful at phone width:
 * run by the `phone` project (390x844) in playwright.expo.config.ts, which the
 * `chromium` (1280x800) project ignores.
 *
 * What the two tests guard, one per design: the wrapper
 * (testID="offline-banner") is 0px high while online, grows to at least 36px
 * with the Khmer sentence when the network drops, and returns to 0px when it
 * comes back. The words stay in the DOM in both states, clipped by
 * overflow:hidden, so the height is what is polled, not their visibility.
 * Test b also asserts the kids Drawer is mounted (the "Close drawer" label of
 * @react-navigation/drawer's overlay), to prove it is on the kids shell. The
 * two shells use separate contexts, signed in once each.
 */
import { test, expect, Page, BrowserContext } from "@playwright/test";
import { CORPORATE_STUDENT, KIDS_STUDENT, loginViaExpoUi } from "./fixtures";

test.describe.configure({ mode: "serial" });

/**
 * Offline banner copy in Khmer — copied verbatim from
 * edtech-expo/src/locales/km.json key `offline.banner`. Never hand-typed.
 */
const OFFLINE_BANNER_KM =
  "អ្នកមិនមានអ៊ិនធឺណេតទេ។ មេរៀនដែលបានទាញយកនៅតែអាចប្រើបាន។";

test.describe("expo web offline banner (phone)", () => {
  let corporateContext: BrowserContext;
  let corporatePage: Page;
  let kidsContext: BrowserContext;
  let kidsPage: Page;

  test.beforeAll(async ({ browser }) => {
    // Corporate shell test context.
    corporateContext = await browser.newContext();
    corporatePage = await corporateContext.newPage();
    await loginViaExpoUi(
      corporatePage,
      CORPORATE_STUDENT.username,
      CORPORATE_STUDENT.password
    );

    // Kids shell test context.
    kidsContext = await browser.newContext();
    kidsPage = await kidsContext.newPage();
    await loginViaExpoUi(
      kidsPage,
      KIDS_STUDENT.username,
      KIDS_STUDENT.password
    );
  });

  test.afterEach(async () => {
    // Network restore guarantee: if a test throws between setOffline(true)
    // and setOffline(false), both contexts stay offline and the next test's
    // page.goto('/') inside loginViaExpoUi navigates offline. Restore both
    // contexts explicitly, even if the current test's own setOffline(false)
    // already ran. The .catch() suppresses harmless errors if a context is
    // already closed.
    await corporateContext.setOffline(false).catch(() => {});
    await kidsContext.setOffline(false).catch(() => {});
  });

  test.afterAll(async () => {
    await corporateContext.close();
    await kidsContext.close();
  });

  test("corporate phone shell shows the offline banner when the network drops and hides it when it returns", async () => {
    // Verify we are in the corporate phone shell (Tabs, not rail or drawer).
    await expect(
      corporatePage.locator('[data-testid="tab-home"]')
    ).toBeVisible();

    const banner = corporatePage.locator('[data-testid="offline-banner"]');

    // Confirm the banner wrapper is in the DOM. Count is 1 because only the
    // subjects screen is mounted on Home; deeper in the stack each mounted
    // screen carries its own banner, so a count assertion elsewhere would
    // need .first().
    await expect(banner).toHaveCount(1);

    // Precondition: banner should animate to 0px height when online
    // (wrapper's overflow:hidden clips the inner alert content).
    await expect
      .poll(async () => (await banner.boundingBox())?.height ?? -1)
      .toBe(0);

    // Go offline — the banner wrapper should animate to 36px (BANNER_HEIGHT).
    await corporateContext.setOffline(true);
    await expect
      .poll(async () => (await banner.boundingBox())?.height ?? -1, {
        timeout: 5000,
      })
      .toBeGreaterThanOrEqual(36);

    // The sentence is in the banner, and on the web it is spoken through the
    // app's one polite live region rather than an alert role on the banner
    // (edtech-expo#163).
    await expect(banner.getByText(OFFLINE_BANNER_KM, { exact: true })).toBeVisible();
    await expect(banner.getByRole("alert")).toHaveCount(0);
    const spoken = corporatePage
      .getByRole("status")
      .filter({ hasText: OFFLINE_BANNER_KM });
    await expect(spoken).toHaveCount(1);
    await expect(spoken).toHaveAttribute("aria-live", "polite");

    // Go back online — the banner wrapper should animate back to 0px.
    await corporateContext.setOffline(false);
    await expect
      .poll(async () => (await banner.boundingBox())?.height ?? -1, {
        timeout: 5000,
      })
      .toBe(0);
    await expect(spoken).toHaveCount(0);
  });

  test("kids phone shell shows the offline banner when the network drops and hides it when it returns", async () => {
    // The kids shell is the Drawer one.
    await expect(
      kidsPage.getByLabel("Close drawer", { exact: true })
    ).toBeAttached();

    const banner = kidsPage.locator('[data-testid="offline-banner"]');
    await expect(banner).toHaveCount(1);
    await expect
      .poll(async () => (await banner.boundingBox())?.height ?? -1)
      .toBe(0);

    await kidsContext.setOffline(true);
    await expect
      .poll(async () => (await banner.boundingBox())?.height ?? -1, {
        timeout: 5000,
      })
      .toBeGreaterThanOrEqual(36);
    await expect(banner.getByText(OFFLINE_BANNER_KM, { exact: true })).toBeVisible();

    await kidsContext.setOffline(false);
    await expect
      .poll(async () => (await banner.boundingBox())?.height ?? -1, {
        timeout: 5000,
      })
      .toBe(0);
  });
});
