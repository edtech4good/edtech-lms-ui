/**
 * Drilldown — catches: the corporate theme silently rendering kids
 * structure (or the reverse — e.g. a bad uitheme claim, a useDesign
 * regression), and the curriculum → grade → module → lesson navigation
 * chain or its lesson list breaking anywhere along the
 * way. LessonSelectionScreen.tsx has a real history of rendering titles with
 * no rows (a `type` key was once compared against a translated string) —
 * titles alone would not catch a repeat of that, so this also asserts a
 * real, known row of each kind.
 */
import { test, expect, Page } from '@playwright/test';
import {
  CORPORATE_STUDENT,
  KM,
  goToFirstDcrsLessonActivities,
  loginViaExpoUi,
  homeGreeting,
} from './fixtures';

test.describe.configure({ mode: 'serial' });

test.describe('expo web drilldown (corporate / DCRS)', () => {
  let page: Page;

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext();
    page = await context.newPage();
    await loginViaExpoUi(page, CORPORATE_STUDENT.username, CORPORATE_STUDENT.password);
  });

  test.afterAll(async () => {
    await page.context().close();
  });

  test('home renders corporate structure, not kids', async () => {
    // This is the assertion the uitheme mutation proof targets: flipping
    // schools.uitheme to 'kids' for "Mekong Inclusive Ventures" removes both
    // of these (SubjectSelectionScreen's isCorporate branch and the (home)
    // layout's isRail nav rail) in favour of the kids DashboardCard grid and
    // CustomDrawer.
    await expect(homeGreeting(page)).toBeVisible();
    await expect(page.getByRole('button', { name: KM.logout })).toBeVisible();
  });

  test('curriculum -> grade -> module -> lesson reaches the activity list', async () => {
    await goToFirstDcrsLessonActivities(page);
    // One "In this lesson" list, learnings then practices then quizzes, each
    // row saying which it is.
    await expect(
      page.getByText(KM.inThisLesson, { exact: true })
    ).toBeVisible();
    const rows = page.locator('[data-testid^="activity-row-"]');
    await expect(rows.first()).toBeVisible();
    const kinds = await rows.evaluateAll((els) =>
      els.map((el) => el.getAttribute("data-testid")!.split("-")[2])
    );
    expect(kinds.join(" ")).toMatch(/^(learning )+(practice )+quiz( quiz)*$/);

    // A title alone would not have caught the real bug this spec is named
    // after (see header comment), so assert real, known rows of each kind:
    // fixed seed:dcrs content. The learning row is titled by the content's
    // own name; practice and quiz rows by their question count, so they are
    // found by their seeded ids (ID.practice1 / ID.quiz1 in both APIs'
    // scripts/seed-dcrs-content.js, kept in lockstep).
    const known = [
      {
        row: rows.filter({ hasText: "Animation: No plan vs clear vision" }),
        says: KM.stepLearning,
      },
      {
        row: page.getByTestId("activity-row-practice-c0000000-0000-4000-8000-000000000014"),
        says: KM.stepPractice,
      },
      {
        row: page.getByTestId("activity-row-quiz-c0000000-0000-4000-8000-000000000018"),
        says: KM.stepQuiz,
      },
    ];
    for (const { row, says } of known) {
      await expect(row).toBeVisible();
      await expect(row.getByText(new RegExp(`^${says}( · .+)?$`))).toBeVisible();
    }
  });
});
