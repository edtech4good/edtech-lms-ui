/**
 * Login — catches: the login form no longer submitting, wrong-password
 * handling silently letting someone through (or the app hanging instead of
 * erroring), and either UI theme's post-login home screen failing to
 * render or hydrate after a real auth round trip.
 */
import { test, expect } from '@playwright/test';
import { CORPORATE_STUDENT, KIDS_STUDENT, KM, loginViaExpoUi, homeGreeting } from './fixtures';

test.describe('expo web login', () => {
  test('wrong password stays on login', async ({ page }) => {
    await page.goto('/');
    await page.locator('input[type="text"]').first().fill(KIDS_STUDENT.username);
    await page.locator('input[type="password"]').first().fill('not-the-real-password');
    await page.getByText(KM.loginButton, { exact: true }).click();

    // Both designs say it at the password field, with no dialog to dismiss.
    const message = page.getByText(KM.invalidCredentials, { exact: true });
    await expect(message).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const field = await page.locator('input[type="password"]').first().boundingBox();
    const text = await message.boundingBox();
    expect(text!.y).toBeGreaterThanOrEqual(field!.y + field!.height - 1);
    expect(text!.y - (field!.y + field!.height)).toBeLessThan(40);
    await expect(page).not.toHaveURL(/\/home/);
  });

  test('kids login (demo.sophea) reaches home', async ({ page }) => {
    await loginViaExpoUi(page, KIDS_STUDENT.username, KIDS_STUDENT.password);
    await expect(page).toHaveURL(/\/home/);
    // What the kids home itself shows (the username is only in the closed
    // menu): its title, and a curriculum card that only a signed-in answer
    // from the API can fill.
    await expect(page.getByText(KM.subjectHeader, { exact: true })).toBeVisible();
    await expect(page.getByRole('button').filter({ hasText: 'Demo Curriculum' })).toBeVisible();
  });

  test('corporate login (miv.verify) reaches home with corporate structure', async ({
    page,
  }) => {
    await loginViaExpoUi(page, CORPORATE_STUDENT.username, CORPORATE_STUDENT.password);
    await expect(page).toHaveURL(/\/home/);
    // Both only render on SubjectSelectionScreen's isCorporate branch and
    // the corporate-only nav rail — kids theme has neither.
    await expect(homeGreeting(page)).toBeVisible();
    await expect(page.getByRole('button', { name: KM.logout })).toBeVisible();
  });
});
