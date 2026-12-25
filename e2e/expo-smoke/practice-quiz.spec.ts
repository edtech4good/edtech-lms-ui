/**
 * Practice & quiz — catches: MCQ options failing to render or submit (e.g.
 * a disabled/hidden question row), the result strip not appearing after
 * submit, the quiz's last-question handoff to the result screen breaking,
 * per-question feedback (questionfeedback) either not reaching the strip
 * when seeded or bleeding into questions that have none, the corporate Quiz
 * screen's header showing something other than the quiz's own seeded name,
 * and the footer's and the result screen's buttons losing their width.
 *
 * All tests are independent (each does its own login + drilldown) on
 * purpose: a failing practice test must not stop the quiz test running.
 */
import { test, expect, Page } from "@playwright/test";
import {
  CORPORATE_STUDENT,
  KM,
  Q1_FEEDBACK,
  goToFirstDcrsLessonActivities,
  loginViaExpoUi,
  waitForQuestionToArm,
} from "./fixtures";

/**
 * The result buttons span the strip's column, edge to edge, and the last one
 * (the way on) takes most of it.
 */
async function expectFillsColumn(page: Page, ...testIDs: string[]) {
  const strip = (await page.getByTestId("result-strip").boundingBox())!;
  const boxes = [];
  for (const id of testIDs) {
    boxes.push((await page.getByTestId(id).boundingBox())!);
  }
  const first = boxes[0];
  const last = boxes[boxes.length - 1];
  expect(Math.abs(first.x - strip.x)).toBeLessThanOrEqual(1);
  expect(
    Math.abs(last.x + last.width - (strip.x + strip.width))
  ).toBeLessThanOrEqual(1);
  expect(last.width).toBeGreaterThan(strip.width / 2);
}

async function submitAnswer(page: Page) {
  await waitForQuestionToArm(page);
  await page.getByRole("button", { name: KM.submitButton }).click();
}

test.describe("expo web practice & quiz (corporate / DCRS)", () => {
  test("practice: tapping an MCQ option and submitting shows the result strip", async ({ page }) => {
    await loginViaExpoUi(
      page,
      CORPORATE_STUDENT.username,
      CORPORATE_STUDENT.password
    );
    await goToFirstDcrsLessonActivities(page);

    // Fixed seed:dcrs content: lesson 1's single practice. v2.1
    // (edtech-expo #93/#94) no longer titles the row "<lesson name>
    // practice" — LessonStepRow's title is pre-composed from question_count
    // alone — so it's located by its stable `activity-row-practice-<id>`
    // testID instead (ID.practice1, c0000000-0000-4000-8000-000000000014,
    // from both API repos' scripts/seed-dcrs-content.js, kept in lockstep;
    // see drilldown.spec.ts's own comment on the same change).
    await page
      .locator(
        '[data-testid="activity-row-practice-c0000000-0000-4000-8000-000000000014"]'
      )
      .click();

    // The seeded WRONG option, by name: options are shuffled, and a right
    // answer would show no feedback for a wrong one.
    await page
      .getByRole("radio", { name: "Family and staff pull the same way" })
      .click();
    await submitAnswer(page);

    // q1 is the one question in the DCRS fixture seeded with
    // questionfeedback: its own message replaces the generic line.
    const strip = page.getByTestId("result-strip");
    await expect(
      strip.getByText(KM.stripIncorrectTitle, { exact: true })
    ).toBeVisible();
    await expect(
      strip.getByText(Q1_FEEDBACK.incorrectMessage, { exact: true })
    ).toBeVisible();
    await expect(
      strip.getByText(KM.stripSummaryWrong, { exact: true })
    ).toHaveCount(0);

    const tryAgain = page.getByTestId("result-tryAgain");
    await expect(tryAgain).toHaveText(KM.incorrectButton);
    await expectFillsColumn(page, "result-showAnswer", "result-tryAgain");
  });

  test("practice: a question with NO feedback still shows the generic message", async ({ page }) => {
    // Fresh login + fresh navigation, same reasoning as the other two tests
    // in this file. Targets lesson 2 ("Your business vision" / q2), which
    // seed-dcrs-content.js deliberately leaves with questionfeedback = null
    // — the negative case for the assertion above, proving ResultPopUp's
    // fallback (`customMessages?.incorrectMessage || t(...)`) still renders
    // the generic i18n string when there is no per-question feedback to show.
    await loginViaExpoUi(
      page,
      CORPORATE_STUDENT.username,
      CORPORATE_STUDENT.password
    );
    await goToFirstDcrsLessonActivities(page, "Your business vision");

    // v2.1: located by testID, not the retired "<lesson name> practice"
    // row title — see the practice test above's own comment.
    // ID.practice2, c0000000-0000-4000-8000-000000000015.
    await page
      .locator(
        '[data-testid="activity-row-practice-c0000000-0000-4000-8000-000000000015"]'
      )
      .click();

    // "We ran out of ice this morning." is q2's seeded incorrect option (see
    // seed-dcrs-content.js) — picked explicitly, not getByRole('radio').first(),
    // for the same shuffle reason as the q1 test above.
    await page
      .getByRole("radio", { name: "We ran out of ice this morning." })
      .click();
    await submitAnswer(page);

    const strip = page.getByTestId("result-strip");
    await expect(
      strip.getByText(KM.stripIncorrectTitle, { exact: true })
    ).toBeVisible();
    await expect(
      strip.getByText(KM.stripSummaryWrong, { exact: true })
    ).toBeVisible();
    // Confirms this really is the fallback path, not q1's own text.
    await expect(
      page.getByText(Q1_FEEDBACK.incorrectMessage, { exact: true })
    ).toHaveCount(0);
  });

  test("quiz: answering every question reaches the result screen", async ({ page }) => {
    // Fresh login + fresh navigation — see header comment: this does not
    // depend on the practice test above having run or passed.
    await loginViaExpoUi(
      page,
      CORPORATE_STUDENT.username,
      CORPORATE_STUDENT.password
    );
    await goToFirstDcrsLessonActivities(page);

    // Fixed seed:dcrs content: lesson 1's single quiz. v2.1: located by
    // testID, not the retired "<lesson name> quiz" row title — see the
    // practice test above's own comment. ID.quiz1,
    // c0000000-0000-4000-8000-000000000018.
    await page
      .locator(
        '[data-testid="activity-row-quiz-c0000000-0000-4000-8000-000000000018"]'
      )
      .click();

    // The corporate Quiz screen's header shows the quiz's own seeded name
    // (`<lesson name> quiz` in seed-dcrs-content.js), not the literal 'Quiz'
    // the Stack falls back to before the screen has set it. The header is the
    // app's own title text (no heading role); the question under it is the
    // screen's heading. exact: true, so a changed name cannot pass as a
    // substring.
    await expect(
      page.getByText("Why direction matters quiz", { exact: true }).last()
    ).toBeVisible();
    await expect(page.getByText("Quiz", { exact: true })).toHaveCount(0);

    // The header counter says "1 of N": read N rather than polling for the
    // result screen mid-loop, where the outgoing question is still mounted.
    const counter = page.getByTestId("practice-progress-label").last();
    await expect(counter).toHaveText(/^1\D+\d+$/);
    const totalQuestions = Number(
      (await counter.innerText()).match(/(\d+)\s*$/)![1]
    );
    expect(totalQuestions).toBeGreaterThan(0);

    // A quiz moves on whether the answer was right or not, so whichever
    // option comes first will do.
    for (let i = 0; i < totalQuestions; i++) {
      await expect(counter).toHaveText(new RegExp(`^${i + 1}\\D`));
      await page.getByRole("radio").first().click();
      await submitAnswer(page);
      await expect(page.getByTestId("result-next")).toHaveText(KM.correctButton);
      await expectFillsColumn(page, "result-next");
      await page.getByTestId("result-next").click();
    }

    await expect(page).toHaveURL(/\/home\/result/);
    await expect(
      page.getByRole("heading", { name: KM.resultHeader })
    ).toBeVisible();

    // A normal button, not a full-width bar: 360 wide on a wide window
    // (the app's FINISH_MAX_WIDTH) and centred under the score ring.
    const doneButton = page.getByRole("button", { name: KM.finishButton });
    await expect(doneButton).toBeVisible();
    const done = await doneButton.boundingBox();
    const score = await page.getByText(/^\d+%$/).last().boundingBox();
    expect(Math.abs(done!.width - 360)).toBeLessThanOrEqual(1);
    expect(
      Math.abs(done!.x + done!.width / 2 - (score!.x + score!.width / 2))
    ).toBeLessThanOrEqual(1);
  });
});
