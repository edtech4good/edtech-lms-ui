/**
 * A teacher opens a lesson as learners see it, and what a teacher's pages keep
 * on the device. No page with a video or a sound is opened: the invented
 * lessons have none, and against the real student API only the practice and
 * quiz rows are tapped.
 */
import { test, expect, Page, Locator, Request } from "@playwright/test";
import {
  CORPORATE_TEACHER,
  KM,
  PREVIEW_LEARNER,
  goToFirstDcrsLessonActivities,
  waitForPressesToArm,
} from "./fixtures";
import { answer, questionOnScreen, questionsIn, Question } from "./kidsPath";
import {
  DESIGNS,
  Invented,
  back,
  choose,
  clockOfPage,
  drawn,
  fillSignIn,
  firstWords,
  go,
  hasTabs,
  inventServer,
  learnerRow,
  learnerRows,
  neverPlay,
  openLearners,
  openLesson,
  openModuleQuiz,
  openMyClass,
  openScores,
  otherDesign,
  readMyProgress,
  sectionName,
  see,
  startingWith,
} from "./teacherPath";
import { T } from "./teacherTexts";
import * as A from "./teacherAnswers";
import type { Design } from "./teacherAnswers";

const { L, CLASS, MODULE, LESSON, QUIZ } = A;

const address = (rest: string) => new RegExp(`/teacher/${rest}`);
const lessonPage = (lessonid: string) => address(`preview/?\\?.*lessonid=${lessonid}`);
const counter = (page: Page) => page.getByTestId("practice-progress-label").filter({ visible: true }).last();
const practiceRow = (page: Page) => startingWith(page, "activity-row-practice-");
const quizRow = (page: Page) => startingWith(page, "activity-row-quiz-");

/** The line that says nothing is saved, with its Close. */
async function expectStrip(page: Page) {
  const strip = see(page, "preview-strip");
  await expect(strip).toContainText(T["teacher.preview.note"]);
  await expect(strip.getByTestId("preview-close")).toBeVisible();
}

/** Answers the questions on screen one after another, the first one wrongly if asked. */
async function answerAll(page: Page, questions: Question[], oneWrong = false) {
  for (let i = 0; i < questions.length; i++) {
    await expect(counter(page)).toHaveText(new RegExp(`^${i + 1}\\D+${questions.length}$`));
    await expectStrip(page);
    const question = await questionOnScreen(page, () => questions);
    await answer(page, question, !(oneWrong && i === 0));
    const next = page.getByTestId("result-next").filter({ visible: true });
    // A practice offers another try after a wrong answer; a quiz goes on.
    const again = page.getByTestId("result-tryAgain").filter({ visible: true });
    await expect(next.or(again).first()).toBeVisible();
    await waitForPressesToArm(page);
    if (await again.isVisible()) {
      await again.click();
      await answer(page, question, true);
      await expect(next).toBeVisible();
      await waitForPressesToArm(page);
    }
    await next.click();
  }
}

const close = (page: Page) => see(page, "preview-close").click();

/** Answers a module quiz: nothing says right or wrong along the way. */
async function answerModuleQuiz(page: Page, questions: Question[]) {
  for (let i = 0; i < questions.length; i++) {
    await expect(counter(page)).toHaveText(new RegExp(`^${i + 1}\\D+${questions.length}$`));
    await expectStrip(page);
    await answer(page, await questionOnScreen(page, () => questions), true);
  }
  await expect(page).toHaveURL(address("preview/result"));
  await expectStrip(page);
}

/** Collects the messages the app shows the person, such as "saved on this device". */
function messagesOf(page: Page) {
  const messages: string[] = [];
  page.on("dialog", (dialog) => {
    messages.push(dialog.message());
    void dialog.dismiss();
  });
  return messages;
}

/** What the app keeps for later: results not yet sent, and marks of progress. */
const keptForLater = (page: Page) =>
  page.evaluate(() => {
    const root = JSON.parse(localStorage.getItem("persist:root") ?? "{}");
    return {
      queued: root.pendingResult ? JSON.parse(root.pendingResult).items : "not kept",
      marks: root.activityProgress ? JSON.parse(root.activityProgress).byUser : "not kept",
    };
  });
const NOTHING_KEPT = { queued: [], marks: {} };

/** What the browser keeps, as one text: the teacher's answers are in the tab's own storage. */
const stored = (page: Page) =>
  page.evaluate(() => [...Object.entries(localStorage), ...Object.entries(sessionStorage)].join("\n"));

async function logOut(page: Page, design: Design) {
  if (design === "kids") {
    await page.getByTestId("menu-button").filter({ visible: true }).last().click();
    await page.getByTestId("kids-menu").getByRole("button", { name: T["drawer.logout"], exact: true }).click();
  } else if (hasTabs(page, design)) {
    await go(page, design, "profile");
    await see(page, "logout-button").click();
  } else {
    await page.getByRole("button", { name: T["drawer.logout"], exact: true }).filter({ visible: true }).click();
  }
  await page.getByTestId("logout-confirm").click();
  await expect(page).toHaveURL(/\/login/);
}

/** The sign-in form that is on screen, filled for the invented learner. */
async function fillLearnerSignIn(page: Page) {
  await page.locator('input[type="text"]').filter({ visible: true }).first().fill(A.INVENTED_LEARNER.username);
  await page.locator('input[type="password"]').filter({ visible: true }).first().fill("invented");
  const words = new RegExp(`^(${T["screen.login.loginButton"]}|${T["screen.login.signInButton"]})$`);
  await page.getByText(words).filter({ visible: true }).click();
  await page.waitForURL(/\/home/, { timeout: 15_000 });
}

async function signInInventedLearner(page: Page) {
  await page.goto("/");
  await fillLearnerSignIn(page);
}

/** A number or a word, drawn as a text of its own. */
const expectDrawn = (box: Locator, text: string) =>
  expect(box.getByText(text, { exact: true }).first()).toBeVisible();

export function teacherPreviewTests(size: { width: number; height: number }) {
  test.use({ viewport: size });
  test.describe.configure({ timeout: 120_000 });

  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });

  for (const design of DESIGNS) {
    test.describe(`${design} design`, () => {
      let server: Invented;

      test.beforeEach(async ({ page }) => {
        server = await inventServer(page, design);
        await neverPlay(page);
      });

      test("preview: a lesson, its practice and its quiz are gone through and nothing is saved", async ({ page }) => {
        const messages = messagesOf(page);
        await openLesson(page, design, LESSON.counting);
        await see(page, "quiz-filter-notYet").click();
        await expect(see(page, "quiz-filter-notYet")).toHaveAttribute("aria-checked", "true");
        const from = server.requests.length;

        await see(page, "quiz-preview").click();
        await expect(page).toHaveURL(lessonPage(LESSON.counting.lessonid));
        await expectStrip(page);

        await practiceRow(page).click();
        await expect(page).toHaveURL(address("preview/practice"));
        await answerAll(page, questionsIn({ data: A.practiceQuestions() }), true);
        await expect(page).toHaveURL(lessonPage(LESSON.counting.lessonid));
        await expectStrip(page);

        await quizRow(page).click();
        await expect(page).toHaveURL(address("preview/quiz"));
        await answerAll(page, questionsIn({ data: A.quizQuestions(QUIZ.counting) }), true);
        await expect(page).toHaveURL(address("preview/result"));
        await expectStrip(page);
        await page.getByRole("button", { name: KM.finishButton, exact: true }).filter({ visible: true }).click();
        await expect(page).toHaveURL(lessonPage(LESSON.counting.lessonid));
        await expectStrip(page);
        // The rows stand as before.
        await expect(practiceRow(page)).toContainText(T["screen.lesson.status.todo"]);
        await expect(quizRow(page)).toContainText(T["screen.lesson.status.quizTodo"]);
        await expect(quizRow(page)).not.toContainText(T["screen.lesson.status.done"]);

        await close(page);
        await expect(page).toHaveURL(address(`scores/${LESSON.counting.lessonid}`));
        await expect(see(page, "quiz-filter-notYet")).toHaveAttribute("aria-checked", "true");
        await expect(page.getByTestId("preview-strip")).toHaveCount(0);

        const walk = server.requests.slice(from);
        const paths = walk.map((r) => r.path).join("\n");
        for (const asked of [`/lesson/${LESSON.counting.lessonid}/learning`, `/question/practice/`, `/question/quiz/`]) {
          expect(paths).toContain(asked);
        }
        expect(walk.filter((r) => r.method !== "GET")).toEqual([]);
        expect(messages).toEqual([]);
        expect(await keptForLater(page)).toEqual(NOTHING_KEPT);
      });

      test("preview: the module quiz is finished, nothing is saved, and its result loaded again leads to Scores", async ({
        page,
      }) => {
        const messages = messagesOf(page);
        await openModuleQuiz(page, design);
        const from = server.requests.length;
        await see(page, "quiz-preview").click();
        await answerModuleQuiz(page, questionsIn({ data: A.levelQuestions(MODULE.main.levelid) }));
        expect(server.requests.slice(from).filter((r) => r.method !== "GET")).toEqual([]);
        expect(messages).toEqual([]);
        expect(await keptForLater(page)).toEqual(NOTHING_KEPT);

        await page.reload();
        await expect(page).toHaveURL(address("scores"));
        await expect(page).not.toHaveURL(address("preview"));
        await expect(see(page, "quiz-learners").or(see(page, "module-choice")).first()).toBeVisible();
        await expect(page.getByTestId("preview-strip")).toHaveCount(0);
      });

      test("preview: a result loaded again shows the lesson, not a result of nothing", async ({ page }) => {
        await openLesson(page, design, LESSON.counting);
        await see(page, "quiz-preview").click();
        await quizRow(page).click();
        await answerAll(page, questionsIn({ data: A.quizQuestions(QUIZ.counting) }));
        await expect(page).toHaveURL(address("preview/result"));
        await page.reload();
        await expect(page).toHaveURL(lessonPage(LESSON.counting.lessonid));
        await expectStrip(page);
        await expect(quizRow(page)).toBeVisible();
        await expect(page.getByTestId("result-picture")).toHaveCount(0);
        await expect(page.getByRole("button", { name: KM.finishButton, exact: true })).toHaveCount(0);
      });

      test("preview: its address without a lesson shows Scores, and the menu works", async ({ page }) => {
        await openMyClass(page);
        await page.goto("/teacher/preview");
        await expect(page).toHaveURL(/\/teacher\/scores\/?$/);
        await expect(see(page, `scores-lesson-${LESSON.counting.lessonid}`)).toBeVisible();
        await expect(page.getByTestId("preview-strip")).toHaveCount(0);
        await go(page, design, "class");
        await expectDrawn(see(page, "teacher-stat-learners"), "12");
      });

      test("preview: a page that cannot be drawn says so, with Back and Retry", async ({ page }) => {
        await openLesson(page, design, LESSON.counting);
        let broken = true;
        server.change = (path, data) => {
          if (broken && path.endsWith("/learning")) data.lessonpractices = 5;
        };
        const message = see(page, "teacher-unavailable-message");
        await see(page, "quiz-preview").click();
        await expect(message).toHaveText(T["screen.offline.unavailable"]);
        await expect(see(page, "teacher-unavailable-retry")).toBeVisible();
        // The corporate menu is not part of the page that failed. The kids menu
        // is opened from a header, which a page of the preview has of its own.
        if (design === "corporate") {
          const place = hasTabs(page, design)
            ? page.getByTestId("tab-teacher-class")
            : page.getByRole("button", { name: sectionName(design, "class"), exact: true }).filter({ visible: true });
          await expect(place).toBeVisible();
        }

        await see(page, "teacher-unavailable-back").click();
        await expect(page).toHaveURL(address(`scores/${LESSON.counting.lessonid}`));
        await expect(see(page, "quiz-learners")).toBeVisible();

        await see(page, "quiz-preview").click();
        await expect(message).toBeVisible();
        broken = false;
        // The app first draws what it kept of the answer that failed, while it
        // asks again: the lesson can take a second press of Retry.
        await expect(async () => {
          const retry = see(page, "teacher-unavailable-retry");
          if (await retry.count()) await retry.click({ timeout: 1_000 });
          await expect(see(page, "preview-strip")).toBeVisible({ timeout: 2_000 });
        }).toPass({ timeout: 15_000 });
        await expectStrip(page);
        await expect(practiceRow(page)).toBeVisible();
        await close(page);
        await expect(page).toHaveURL(address(`scores/${LESSON.counting.lessonid}`));

        // What was seen before is still there without the server.
        server.down = /./;
        await go(page, design, "class");
        await expectDrawn(see(page, "teacher-stat-learners"), "12");
      });

      test("preview address: a signed-in learner who types it lands on a page of their own", async ({ page }) => {
        await signInInventedLearner(page);
        for (const rest of [
          `?lessonid=${LESSON.counting.lessonid}`,
          `/quiz?kind=level&levelid=${MODULE.main.levelid}`,
        ]) {
          await page.goto(`/teacher/preview${rest}`);
          await expect(page).toHaveURL(/\/home/);
          await expect(page.getByTestId("preview-strip")).toHaveCount(0);
          await expect(page.getByTestId("question-heading")).toHaveCount(0);
        }
      });

      test("preview address: a learner who signs in after a teacher cannot go back into it", async ({ page }) => {
        await openLesson(page, design, LESSON.counting);
        await see(page, "quiz-preview").click();
        await expectStrip(page);
        await close(page);
        await go(page, design, "class");
        await logOut(page, design);
        // Without loading the app anew: the browser still has the teacher's addresses.
        await fillLearnerSignIn(page);
        for (let step = 0; step < 2; step++) {
          await page.goBack();
          await page.waitForLoadState("networkidle");
          await expect(page).toHaveURL(/\/home/);
          await expect(page.getByTestId("preview-strip")).toHaveCount(0);
        }
      });

      test("preview: a hard question opens the quiz at that question, and Close leads back", async ({ page }) => {
        await openLesson(page, design, LESSON.counting);
        await see(page, "quiz-question-5").click();
        await expect(page).toHaveURL(address("preview/quiz"));
        await expectStrip(page);
        await expect(counter(page)).toHaveText(/^5\D+8$/);
        await close(page);
        await expect(page).toHaveURL(address(`scores/${LESSON.counting.lessonid}`));
        await expect(see(page, "quiz-learners")).toBeVisible();
      });

      test("preview: the module quiz's page opens the module quiz", async ({ page }) => {
        await openModuleQuiz(page, design);
        await see(page, "quiz-preview").click();
        await expect(page).toHaveURL(address("preview/quiz\\?.*kind=level"));
        await expectStrip(page);
        await expect(page.getByTestId("question-heading").last()).toHaveText("Module question one");
        await close(page);
        await expect(page).toHaveURL(address(`scores/module/${MODULE.main.levelid}`));
      });

      test("preview: a lesson without a quiz opens from its row on Scores", async ({ page }) => {
        await openScores(page, design);
        const row = see(page, `scores-lesson-${LESSON.noQuiz.lessonid}`);
        await expect(row).toContainText(T["teacher.scores.noQuiz"]);
        await expect(row).toHaveAttribute("role", "button");
        await row.click();
        await expect(page).toHaveURL(address(`scores/${LESSON.noQuiz.lessonid}`));
        await see(page, "quiz-preview").click();
        await expect(page).toHaveURL(lessonPage(LESSON.noQuiz.lessonid));
        await expectStrip(page);
        await expect(practiceRow(page)).toBeVisible();
        await expect(quizRow(page)).toHaveCount(0);
      });

      test("preview: a lesson the class has not reached opens too, its quiz first if wanted", async ({ page }) => {
        await openMyClass(page);
        await choose(page, "class-choice", CLASS.b.standardid);
        await go(page, design, "scores");
        const row = see(page, `scores-lesson-${LESSON.hard.lessonid}`);
        await expect(row).toContainText(T["teacher.scores.nobody"]);
        await row.click();
        await see(page, "quiz-preview").click();
        await expect(page).toHaveURL(lessonPage(LESSON.hard.lessonid));
        await quizRow(page).click();
        await expect(page).toHaveURL(address("preview/quiz"));
        await expectStrip(page);
        await expect(page.getByTestId("question-heading").last()).toHaveText("A hard question");
        await expect(counter(page)).toHaveText(/^1\D+2$/);
      });

      test("kept answers: after a reload with no server, what was seen shows and says so", async ({ page }) => {
        await openLearners(page, design);
        const listAt = await clockOfPage(page);
        await learnerRow(page, L.anna).click();
        await expect(see(page, "teacher-learner-percent")).toHaveText("80%");
        const learnerAt = await clockOfPage(page);
        await expect.poll(() => stored(page)).toContain(`learner/${L.anna.studentid}`);

        server.down = /./;
        await page.reload();
        const note = see(page, "teacher-saved-note");
        const saved = T["teacher.saved"].split("{{")[0];
        await expect(see(page, "teacher-learner-percent")).toHaveText("80%");
        await expect(note).toContainText(saved);
        await expect(note).toContainText(learnerAt);
        await go(page, design, "class");
        await expect(drawn(see(page, "teacher-stat-learners"))).toContainText("12");
        await expect(note).toContainText(saved);
        await expect(note).toContainText(listAt);
        await go(page, design, "learners");
        await expect(learnerRows(page).first()).toBeVisible();
        await expect(note).toContainText(saved);
        await expect(note).toContainText(listAt);
        await learnerRow(page, L.bora).click();
        await expect(see(page, "teacher-unavailable-message")).toHaveText(T["screen.offline.needsConnection"]);

        server.down = null;
        await see(page, "teacher-unavailable-retry").click();
        await expect(see(page, "teacher-learner-percent")).toHaveText("30%");
        await back(page);
        await go(page, design, "class");
        await expect(see(page, "teacher-class-stats")).toBeVisible();
        await expect(note).toHaveCount(0);
      });

      test("kept answers: log out leaves none, and the next teacher never sees them", async ({ page }) => {
        await openLearners(page, design);
        await learnerRow(page, L.anna).click();
        await expect(see(page, "teacher-learner-percent")).toBeVisible();
        const names = [L.anna, L.bora, L.sokhaK].map((l) => l.username);
        await expect.poll(() => stored(page)).toContain(names[0]);

        await go(page, design, "class");
        await logOut(page, design);
        await expect
          .poll(async () => {
            const kept = await stored(page);
            return names.filter((name) => kept.includes(name));
          })
          .toEqual([]);

        await page.reload();
        let release = () => {};
        server.held = new Promise<void>((resolve) => (release = resolve));
        await fillSignIn(page, A.SECOND_TEACHER.username, "invented");
        await expect(see(page, "teacher-loading")).toBeVisible();
        const said = await page.evaluate(() => document.body.innerText);
        expect(A.FIRST_ONLY.filter((word) => said.includes(word))).toEqual([]);
        server.held = null;
        release();
        await expect(see(page, "class-choice")).toContainText(CLASS.z.standardname);
        await go(page, otherDesign(design), "learners");
        await expect.poll(() => firstWords(learnerRows(page))).toEqual(["Nimol", "Ratha"]);
      });
    });
  }
}

// ---- against the real student API ---------------------------------------------------------------------------------

/** The seed's lesson that the test below opens. */
const SEED_LESSON = { lessonid: "c0000000-0000-4000-8000-000000000008" };

/** The corporate design only: the seed's kids teachers have no module to open. */
export function teacherPreviewRealServerTests(size: { width: number; height: number }) {
  test.use({ viewport: size });
  test.describe.configure({ timeout: 150_000 });

  test.beforeEach(async ({ page }) => {
    await neverPlay(page);
  });

  async function signInLearner(page: Page) {
    await page.goto("/");
    await page.locator('input[type="text"]').filter({ visible: true }).first().fill(PREVIEW_LEARNER.username!);
    await page.locator('input[type="password"]').filter({ visible: true }).first().fill(PREVIEW_LEARNER.password);
    const words = new RegExp(`^(${T["screen.login.loginButton"]}|${T["screen.login.signInButton"]})$`);
    await page.getByText(words).filter({ visible: true }).click();
    await page.waitForURL(/\/home/, { timeout: 15_000 });
  }

  // The preview is the teacher's: nothing here stores a result for the learner.
  test("preview: after it, a learner on the same browser finds nothing of it", async ({ page }) => {
    test.skip(!CORPORATE_TEACHER.username, "E2E_EXPO_CORPORATE_TEACHER is not set");
    test.skip(!PREVIEW_LEARNER.username, "E2E_EXPO_PREVIEW_LEARNER is not set: the seeds make no learner of its own");
    const requests: Request[] = [];
    page.on("request", (request) => requests.push(request));

    const theirs = async () => {
      await signInLearner(page);
      await goToFirstDcrsLessonActivities(page);
      await expect(practiceRow(page)).toBeVisible();
      await expect(quizRow(page)).toBeVisible();
      await page.waitForLoadState("networkidle");
      const rows = [await practiceRow(page).innerText(), await quizRow(page).innerText()];
      await page.goto("/home/courses");
      const progress = await readMyProgress(page, "corporate");
      await logOut(page, "corporate");
      return { rows, progress };
    };
    const before = await theirs();
    // Against before alone, a mark left by an earlier run would pass for good.
    expect(before.rows[0]).toContain(T["screen.lesson.status.todo"]);
    expect(before.rows[1]).toContain(T["screen.lesson.status.quizTodo"]);
    expect(before.progress.done).toBe(0);

    const loaded: { practice: Question[]; quiz: Question[] } = { practice: [], quiz: [] };
    await page.route(/\/question\/(practice|quiz)\/[^/?]+(\?|$)/, async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      const response = await route.fetch();
      const body = await response.json();
      loaded[route.request().url().includes("/practice/") ? "practice" : "quiz"] = questionsIn(body);
      await route.fulfill({ response, json: body });
    });
    const classes = page.waitForResponse((res) => /\/teacher\/classes(\?|$)/.test(res.url()) && res.request().method() === "GET");
    classes.catch(() => undefined);
    await page.goto("/");
    await fillSignIn(page, CORPORATE_TEACHER.username!, CORPORATE_TEACHER.password);
    test.skip((await classes).status() === 404, "this student API has no teacher routes");
    await expect(see(page, "teacher-class-stats")).toBeVisible();
    const from = requests.length;
    await go(page, "corporate", "scores");
    await see(page, `scores-lesson-${SEED_LESSON.lessonid}`).click();
    await see(page, "quiz-preview").click();
    await expect(page).toHaveURL(lessonPage(SEED_LESSON.lessonid));
    await practiceRow(page).click();
    await expect.poll(() => loaded.practice.length).toBeGreaterThan(0);
    await answerAll(page, loaded.practice);
    await expect(page).toHaveURL(lessonPage(SEED_LESSON.lessonid));
    await quizRow(page).click();
    await expect.poll(() => loaded.quiz.length).toBeGreaterThan(0);
    await answerAll(page, loaded.quiz);
    await expect(page).toHaveURL(address("preview/result"));
    await close(page);
    await expect(page).toHaveURL(address(`scores/${SEED_LESSON.lessonid}`));

    const appOrigin = new URL(page.url()).origin;
    const walk = requests
      .slice(from)
      .filter((r) => new URL(r.url()).origin !== appOrigin && r.method() !== "OPTIONS");
    expect(walk.length).toBeGreaterThan(3);
    expect(walk.filter((r) => r.method() !== "GET").map((r) => `${r.method()} ${new URL(r.url()).pathname}`)).toEqual([]);

    await logOut(page, "corporate");
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await neverPlay(page);
    expect(await theirs()).toEqual(before);
  });
}
