/**
 * A teacher opens a lesson as learners see it, and what a teacher's pages keep
 * on the device. No page with a video or a sound is opened: the invented
 * lessons have none, and against the real student API only the practice and
 * quiz rows are tapped.
 */
import { test, expect, Page, Request } from "@playwright/test";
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
  fillSignIn,
  firstWords,
  go,
  hasTabs,
  inventServer,
  learnerRow,
  learnerRows,
  openLearners,
  openLesson,
  openModuleQuiz,
  openMyClass,
  openScores,
  otherDesign,
  readMyProgress,
  see,
  startingWith,
} from "./teacherPath";
import { T } from "./teacherTexts";
import * as A from "./teacherAnswers";
import type { Design } from "./teacherAnswers";

const { L, CLASS, MODULE, LESSON, QUIZ } = A;

/** Nothing that plays is ever asked for, whatever a page holds. */
async function neverPlay(page: Page) {
  await page.route(/\.(mp4|m4v|webm|mov|mp3|m4a|wav|ogg)(\?|$)/i, (route) => route.abort());
}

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
        expect(paths).not.toContain("/lesson/learning/");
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
      });

      test("kept answers: after a reload with no server, what was seen shows and says so", async ({ page }) => {
        await openLearners(page, design);
        await learnerRow(page, L.anna).click();
        await expect(see(page, "teacher-learner-percent")).toHaveText("80%");
        await expect.poll(() => stored(page)).toContain(`learner/${L.anna.studentid}`);

        server.down = /./;
        await page.reload();
        const note = see(page, "teacher-saved-note");
        const saved = T["teacher.saved"].split("{{")[0];
        await expect(see(page, "teacher-learner-percent")).toHaveText("80%");
        await expect(note).toContainText(saved);
        await go(page, design, "class");
        await expect(see(page, "teacher-stat-learners")).toContainText("12");
        await expect(note).toContainText(saved);
        await go(page, design, "learners");
        await expect(learnerRows(page).first()).toBeVisible();
        await expect(note).toContainText(saved);
        await learnerRow(page, L.bora).click();
        await expect(see(page, "teacher-unavailable-message")).toHaveText(T["screen.offline.needsConnection"]);

        server.down = null;
        await see(page, "teacher-unavailable-retry").click();
        await expect(see(page, "teacher-learner-percent")).toHaveText("30%");
        await back(page);
        await go(page, design, "class");
        await expect(see(page, "teacher-class-stats")).toBeVisible();
        const retry = see(page, "teacher-saved-retry");
        if (await retry.isVisible()) await retry.click();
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

/** The seed's lesson that both tests below open. */
const DCRS_LESSON = { lessonid: "c0000000-0000-4000-8000-000000000008", name: "Why direction matters" };

/** The corporate design only: the seed's kids teachers have no module to open. */
export function teacherPreviewRealServerTests(size: { width: number; height: number }) {
  test.use({ viewport: size });
  test.describe.configure({ timeout: 150_000 });

  test.beforeEach(async ({ page }) => {
    await neverPlay(page);
  });

  async function signInLearner(page: Page) {
    await page.goto("/");
    await page.locator('input[type="text"]').filter({ visible: true }).first().fill(PREVIEW_LEARNER.username);
    await page.locator('input[type="password"]').filter({ visible: true }).first().fill(PREVIEW_LEARNER.password);
    const words = new RegExp(`^(${T["screen.login.loginButton"]}|${T["screen.login.signInButton"]})$`);
    await page.getByText(words).filter({ visible: true }).click();
    await page.waitForURL(/\/home/, { timeout: 15_000 });
  }

  test("preview address: a signed-in learner who types it lands on a page of their own", async ({ page }) => {
    await signInLearner(page);
    for (const rest of [`?lessonid=${DCRS_LESSON.lessonid}`, "/quiz?kind=level&levelid=c0000000-0000-4000-8000-000000000006"]) {
      await page.goto(`/teacher/preview${rest}`);
      await expect(page).toHaveURL(/\/home/);
      await expect(page.getByTestId("preview-strip")).toHaveCount(0);
      await expect(page.getByTestId("question-heading")).toHaveCount(0);
    }
  });

  test("preview: after it, a learner on the same browser finds nothing of it", async ({ page }) => {
    test.skip(!CORPORATE_TEACHER.username, "E2E_EXPO_CORPORATE_TEACHER is not set");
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
    await see(page, `scores-lesson-${DCRS_LESSON.lessonid}`).click();
    await see(page, "quiz-preview").click();
    await expect(page).toHaveURL(lessonPage(DCRS_LESSON.lessonid));
    await practiceRow(page).click();
    await expect.poll(() => loaded.practice.length).toBeGreaterThan(0);
    await answerAll(page, loaded.practice);
    await expect(page).toHaveURL(lessonPage(DCRS_LESSON.lessonid));
    await quizRow(page).click();
    await expect.poll(() => loaded.quiz.length).toBeGreaterThan(0);
    await answerAll(page, loaded.quiz);
    await expect(page).toHaveURL(address("preview/result"));
    await close(page);
    await expect(page).toHaveURL(address(`scores/${DCRS_LESSON.lessonid}`));

    const appOrigin = new URL(page.url()).origin;
    const walk = requests
      .slice(from)
      .filter((r) => new URL(r.url()).origin !== appOrigin && r.method() !== "OPTIONS");
    expect(walk.length).toBeGreaterThan(3);
    expect(walk.filter((r) => r.method() !== "GET").map((r) => `${r.method()} ${new URL(r.url()).pathname}`)).toEqual([]);
    expect(walk.filter((r) => r.url().includes("/lesson/learning/"))).toEqual([]);

    await logOut(page, "corporate");
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await neverPlay(page);
    expect(await theirs()).toEqual(before);
  });
}
