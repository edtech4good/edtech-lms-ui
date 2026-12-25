/**
 * The kids design's learner path, in Khmer: cards that fit the window, the
 * module screen's next step, a practice, a lesson quiz, the menu and the
 * profile. phone-kids-path.spec.ts and kids-tablet-path.spec.ts run it at
 * their own window sizes.
 *
 * Content is what `npm run seed:content` makes (one curriculum, grade and
 * module, two lessons). What that seed lacks (more cards, a module quiz, a
 * finished lesson, a progress figure) is put into the one response that
 * carries it, with invented names.
 */
import { test, expect, Page } from "@playwright/test";
import {
  KIDS_STUDENT,
  KM,
  loginViaExpoUi,
  waitForPressesToArm,
} from "./fixtures";
import { expectInWindow, expectNoOverlap } from "./layout";

/** Strings copied from edtech-expo/src/locales/km.json. */
const K = {
  myProgress: "វឌ្ឍនភាពរបស់ខ្ញុំ", // screen.myProgress.title
  profile: "ប្រវត្តិរូប", // drawer.profile
  logout: "ចាកចេញ", // drawer.logout
  logoutTitle: "ចាកចេញពីគណនីមែនទេ?", // screen.profile.logoutConfirmTitle
  statusDone: "បានបញ្ចប់", // screen.lesson.status.done
  statusTodo: "មិនទាន់ចាប់ផ្តើម", // screen.lesson.status.todo
  tryAgain: "សូមព្យាយាមម្តងទៀត", // screen.practice.incorrectButton
  showAnswer: "បង្ហាញចម្លើយ", // screen.practice.showAnswerButton
  finish: "រួចរាល់", // screen.result.finishButton
  lessonCounts: [
    "មេរៀន {{done}} ក្នុងចំណោម {{total}}", // screen.library.lessonsProgress
    "មេរៀន {{done}} ក្នុងចំណោម {{total}} · ទទួលវិញ្ញាបនបត្រពេលបញ្ចប់", // screen.level.progressWithCertificate
  ],
  score: "អ្នកឆ្លើយត្រូវ {{score}} លើ {{max}}។", // corporate.result.score
  moduleQuizChip: "តេស្តម៉ូឌុល", // screen.level.moduleQuiz.chip
  profileLabels: {
    studentId: "អត្តលេខសិស្ស",
    memberSince: "ជាសមាជិកតាំងពី",
    firstName: "ឈ្មោះ",
    lastName: "នាមត្រកូល",
    dateOfBirth: "ថ្ងៃខែឆ្នាំកំណើត",
    mobile: "លេខទូរសព្ទ",
  },
};

const fill = (template: string, values: Record<string, number>) =>
  template.replace(/{{(\w+)}}/g, (_, key) => String(values[key]));

const CURRICULUM = "Demo Curriculum";
const GRADE = "Grade 1";
const MODULE = "Level 1";
const LESSONS = ["Counting to ten", "Reading simple words"];

const card = (page: Page, name: string) =>
  page.getByRole("button").filter({ hasText: name }).last();
const lessonCards = (page: Page) => page.locator('[data-testid^="lesson-row-"]');
const activityCards = (page: Page) =>
  page.locator('[data-testid^="activity-row-"]');

/**
 * Rewrites the JSON of one API answer before the app reads it. An answer that
 * cannot be fetched any more (the test is over) is let go.
 */
async function rewrite(page: Page, url: RegExp, change: (body: any) => void) {
  await page.route(url, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    try {
      const response = await route.fetch();
      const body = await response.json();
      change(body);
      await route.fulfill({ response, json: body });
    } catch {
      await route.abort().catch(() => undefined);
    }
  });
}

const LEVELS_OF_GRADE = /\/level\/grade\/[^/?]+(\?|$)/;
const LESSONS_OF_LEVEL = /\/lesson\/level\/[^/?]+(\?|$)/;
const STEPS_OF_LEVEL = /\/lesson\/level\/[^/?]+\/steps(\?|$)/;

/** More modules than the seed has, ahead of the real one, so the columns fill. */
async function addModules(page: Page) {
  const names = ["មេរៀនសាកល្បងទីមួយ", "Invented module two", "មេរៀនសាកល្បងទីបី"];
  await rewrite(page, LEVELS_OF_GRADE, (body) => {
    const real = body.data[0];
    body.data.unshift(
      ...names.map((levelname, i) => ({
        ...real,
        levelid: `e0000000-0000-4000-8000-00000000000${i}`,
        levelname,
        levelorder: 0,
        textLanguage: undefined,
      }))
    );
  });
}

async function addLessons(page: Page) {
  const names = ["ការរាប់សាកល្បង", "Invented lesson two", "ការអានសាកល្បង"];
  await rewrite(page, LESSONS_OF_LEVEL, (body) => {
    const real = body.data.lesson[0];
    body.data.lesson.unshift(
      ...names.map((lessonname, i) => ({
        ...real,
        lessonid: `e1000000-0000-4000-8000-00000000000${i}`,
        lessonname,
        lessonorder: 0,
        textLanguage: undefined,
      }))
    );
  });
}

async function signIn(page: Page) {
  await loginViaExpoUi(page, KIDS_STUDENT.username, KIDS_STUDENT.password);
}

async function openModules(page: Page) {
  await signIn(page);
  await card(page, CURRICULUM).click();
  await card(page, GRADE).click();
  await expect(page).toHaveURL(/\/home\/units/);
}

async function openModule(page: Page) {
  await openModules(page);
  await card(page, MODULE).click();
  await expect(page).toHaveURL(/\/home\/levels/);
}

async function openLesson(page: Page, name = LESSONS[0]) {
  await openModule(page);
  await card(page, name).click();
  await expect(page).toHaveURL(/\/home\/lessons/);
}

type Option = { questionoptiontext: string; questionoptioniscorrect: boolean };
type Question = { text: string; options: Option[] };

/** The questions of a practice or quiz answer, whatever wraps the list. */
function questionsIn(body: any): Question[] {
  const data = body.data;
  const list: any[] = Array.isArray(data)
    ? data
    : (Object.values(data).find(Array.isArray) as any[]);
  return list.map((row) => ({
    text: row.question.questionobject.questiontext,
    options: row.question.questionobject.questionoptions,
  }));
}

/** The question on screen, matched by its heading. */
async function questionOnScreen(page: Page, loaded: () => Question[]) {
  const heading = page.getByTestId("question-heading").last();
  await expect(heading).toBeVisible();
  const text = (await heading.innerText()).trim();
  // Read now, not when called: the answer may still have been on its way.
  const questions = loaded();
  const found = questions.find((q) => q.text === text);
  expect(found, `no question reads "${text}"`).toBeTruthy();
  return found!;
}

/** Taps every option that is (or one that is not) correct, then submits. */
async function answer(page: Page, question: Question, right: boolean) {
  const picks = right
    ? question.options.filter((o) => o.questionoptioniscorrect)
    : question.options.filter((o) => !o.questionoptioniscorrect).slice(0, 1);
  for (const option of picks) {
    const name = option.questionoptiontext;
    await page
      .getByRole("radio", { name, exact: true })
      .or(page.getByRole("checkbox", { name, exact: true }))
      .last()
      .click();
  }
  await waitForPressesToArm(page);
  await page.getByTestId("footer-submit").click();
}

async function openMenu(page: Page) {
  await page.locator('[data-testid="menu-button"]:visible').last().click();
  return page.getByTestId("kids-menu");
}

export function kidsPathTests(size: { width: number; height: number }) {
  test.use({ viewport: size });
  // Several screens and a full quiz take longer than the suite's default.
  test.describe.configure({ timeout: 60_000 });

  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });

  test("module and lesson cards are inside the window, and the last one opens", async ({
    page,
  }) => {
    expect(page.viewportSize()).toEqual(size);
    await addModules(page);
    await addLessons(page);
    await openModules(page);

    const modules = page
      .getByRole("button")
      .filter({ hasText: /Level 1|Invented module|មេរៀនសាកល្បង/ });
    await expect(modules).toHaveCount(4);
    await expectInWindow(modules);
    await expect(modules.last()).toContainText(MODULE);
    await modules.last().click();
    await expect(page).toHaveURL(/\/home\/levels/);

    await expect(lessonCards(page)).toHaveCount(5);
    await expectInWindow(lessonCards(page));
    await expect(lessonCards(page).last()).toContainText(LESSONS[1]);
    await lessonCards(page).last().click();
    await expect(page).toHaveURL(/\/home\/lessons/);
    await expect(page.getByText(LESSONS[1], { exact: true }).last()).toBeVisible();

    // The activity cards: a video, a practice and a quiz at the least.
    await expect(activityCards(page).nth(2)).toBeVisible();
    await expectInWindow(activityCards(page));
  });

  test("the module screen leads to the next lesson and to the module quiz", async ({
    page,
  }) => {
    // The first lesson finished, the second not started, and a module quiz.
    await rewrite(page, LESSONS_OF_LEVEL, (body) => {
      body.data.lesson.forEach((lesson: any) => {
        const first = lesson.lessonname === LESSONS[0];
        lesson.completed = first;
        lesson.progress = first ? 100 : 0;
      });
    });
    let levelId = "";
    await rewrite(page, STEPS_OF_LEVEL, (body) => {
      const data = body.data ?? body;
      levelId = data.levelid;
      // Lesson order is the order of the seed: the first is the finished one.
      data.lessons.forEach((lesson: any) => {
        const done = lesson.lessonid.endsWith("000000000009");
        for (const list of [lesson.learnings, lesson.practices, lesson.quizzes])
          for (const item of list ?? []) item.status = done ? "done" : "todo";
      });
      data.levelquiz = {
        status: "todo",
        attempts: 0,
        best_percentage: null,
        question_count: 1,
      };
    });
    const invented = "តើមួយណាជាសំណួរសាកល្បង?";
    await page.route(/\/question\/level\/[^/?]+(\?|$)/, (route) =>
      route.fulfill({
        headers: { "access-control-allow-origin": "*" },
        json: {
          data: {
            levelid: levelId,
            levelquizquestions: [
              {
                levelquizquestionid: "e2000000-0000-4000-8000-000000000001",
                levelquizquestionorder: 1,
                levelquizquestionstatus: true,
                questionid: "e2000000-0000-4000-8000-000000000002",
                question: {
                  questionid: "e2000000-0000-4000-8000-000000000002",
                  templatetypeid: 1,
                  questionobject: {
                    questiontext: invented,
                    questionheading: { headingtext: invented, headingfile: null },
                    questionoptions: ["ក", "ខ"].map((text, i) => ({
                      questionoptionid: `invented-option-${i}`,
                      questionoptiontext: text,
                      questionoptionvalue: text,
                      questionoptionistext: true,
                      questionoptioniscorrect: i === 0,
                      questionoptionsequence: i + 1,
                      questionoptionfile: null,
                      questionassociate: null,
                    })),
                    questiondistractors: [],
                    questionfile: null,
                  },
                },
              },
            ],
          },
        },
      })
    );
    await openModule(page);

    await expect(lessonCards(page)).toHaveCount(2);
    const count = await lessonCards(page).count();
    await expect(
      page.getByText(
        new RegExp(
          `^(${K.lessonCounts.map((t) => fill(t, { done: 1, total: count })).join("|")})$`
        )
      )
    ).toBeVisible();

    const next = lessonCards(page).filter({ hasText: LESSONS[1] });
    await expect(next.getByTestId("cta-pill")).toBeVisible();
    await expect(page.getByTestId("cta-pill")).toHaveCount(1);

    const quizCard = page.getByTestId("module-quiz-row");
    await expect(quizCard).toContainText(K.moduleQuizChip);
    await expectInWindow(quizCard);

    const footer = page.getByTestId("kids-footer").getByRole("button");
    await expectInWindow(footer, { vertical: true });
    await footer.click();
    await expect(page).toHaveURL(/\/home\/lessons\?lessonid=[^&]*00000000000a/);
    await expect(page.getByText(LESSONS[1], { exact: true }).last()).toBeVisible();

    await page.getByRole("button", { name: KM.back }).last().click();
    await quizCard.click();
    await expect(page).toHaveURL(/\/home\/quizzes\/1\?.*kind=level/);
    await expect(page.getByTestId("question-heading")).toHaveText(invented);
  });

  test("a practice: try again after a wrong answer, finish, and the card says done", async ({
    page,
  }) => {
    // Not started as far as the server says, so the change is this run's own.
    const asTodo = (items: any[] | undefined) =>
      items?.forEach((item) => {
        item.status = "todo";
      });
    await rewrite(page, STEPS_OF_LEVEL, (body) => {
      (body.data ?? body).lessons.forEach((l: any) => asTodo(l.practices));
    });
    await rewrite(page, /\/activities\/progress(\?|$)/, (body) =>
      asTodo(body.data.practices)
    );
    let questions: Question[] = [];
    await rewrite(page, /\/question\/practice\/[^/?]+(\?|$)/, (body) => {
      questions = questionsIn(body);
    });
    await openLesson(page);

    const item = page.locator('[data-testid^="activity-row-practice-"]');
    await expect(item).toContainText(K.statusTodo);
    await item.click();

    const counter = page.getByTestId("practice-progress-label").last();
    const inView = (testID: string) =>
      expectInWindow(page.getByTestId(testID), { vertical: true });

    const first = await questionOnScreen(page, () => questions);
    await expectInWindow(counter, { vertical: true });
    await inView("footer-submit");
    await answer(page, first, false);
    const tryAgain = page.getByTestId("result-tryAgain");
    await expect(tryAgain).toHaveText(K.tryAgain);
    await expect(page.getByText(K.showAnswer, { exact: true })).toHaveCount(0);
    await inView("result-tryAgain");
    await waitForPressesToArm(page);
    await tryAgain.click();
    await waitForPressesToArm(page);

    const saved = page.waitForResponse(
      (res) =>
        res.request().method() === "POST" &&
        /\/result\/lesson\/practice\//.test(res.url())
    );
    for (let i = 0; i < questions.length; i++) {
      // The counter shows the question it belongs to before it is answered.
      await expect(counter).toContainText(new RegExp(`^${i + 1}\\D`));
      await expectInWindow(counter, { vertical: true });
      await answer(page, await questionOnScreen(page, () => questions), true);
      await inView("result-next");
      await waitForPressesToArm(page);
      await page.getByTestId("result-next").click();
    }
    expect((await saved).ok()).toBe(true);

    await expect(page).toHaveURL(/\/home\/lessons/);
    await expect(item).toContainText(K.statusDone);
    await expect(item).not.toContainText(K.statusTodo);
    await expect(item.getByTestId("status-icon-done")).toBeVisible();
  });

  test("a lesson quiz: a whole percent, the score, and finishing goes back to the lesson", async ({
    page,
  }) => {
    // No awards answer: a module already at its award mark from earlier runs
    // would open the "award earned" sheet over the result.
    await page.route(/\/student\/awards\/overview/, (route) => route.abort());
    // Three questions, so that one right answer is a third.
    let questions: Question[] = [];
    await rewrite(page, /\/question\/quiz\/[^/?]+(\?|$)/, (body) => {
      const list: any[] = Array.isArray(body.data)
        ? body.data
        : (Object.values(body.data).find(Array.isArray) as any[]);
      list.splice(3);
      questions = questionsIn(body);
    });
    await openLesson(page);
    await page.locator('[data-testid^="activity-row-quiz-"]').click();
    await expect(page).toHaveURL(/\/home\/quizzes/);

    for (let i = 0; i < 3; i++) {
      await expect(page.getByTestId("practice-progress-label").last()).toContainText(
        new RegExp(`^${i + 1}\\D`)
      );
      await answer(page, await questionOnScreen(page, () => questions), i === 0);
      await expect(page.getByTestId("result-next")).toBeVisible();
      await waitForPressesToArm(page);
      await page.getByTestId("result-next").click();
    }

    await expect(page).toHaveURL(/\/home\/result/);
    const card = page.getByTestId("result-card");
    await expect(card.getByText(/^[\d.,]+%$/)).toHaveText("33%");
    await expect(card).not.toContainText(/\d[.,]\d+\s*%|33\.3/);
    await expect(
      card.getByText(fill(K.score, { score: 1, max: 3 }), { exact: true })
    ).toBeVisible();

    const finish = page.getByRole("button", { name: K.finish, exact: true });
    await expectInWindow(finish, { vertical: true });
    await finish.click();
    await expect(page).toHaveURL(/\/home\/lessons\?lessonid=[^&]*000000000009/);
    await expect(page.getByTestId("result-card")).toHaveCount(0);
    await expect(activityCards(page).first()).toBeVisible();
  });

  test("the menu opens My progress, and logging out asks first", async ({
    page,
  }) => {
    // The module and its course are given different counts, so that neither
    // percent can pass for the other. Set outright: what earlier tests saved
    // for this learner must not show.
    const count = (row: any, completed: number, total: number) =>
      Object.assign(row, { lessonsCompleted: completed, lessonsTotal: total });
    let summary: any;
    await rewrite(page, /\/student\/progress\/summary(\?|$)/, (body) => {
      summary = body.data ?? body;
      summary.curricula.forEach((c: any) => {
        count(c, 3, 5);
        c.grades.forEach((g: any) => {
          count(g, 3, 5);
          g.levels.forEach((l: any) =>
            Object.assign(count(l, 1, 4), { completed: false })
          );
        });
        const grade = c.grades[0];
        const level = grade.levels[0];
        c.currentLevel = {
          levelid: level.levelid,
          levelname: level.levelname,
          gradeid: grade.gradeid,
          gradename: grade.gradename,
          lessonsCompleted: 1,
          lessonsTotal: 4,
        };
      });
    });
    const percentOf = (row: any) =>
      `${Math.round((100 * row.lessonsCompleted) / row.lessonsTotal)}%`;

    await openModules(page);
    await expect.poll(() => summary).toBeTruthy();
    const course = summary.curricula.find((c: any) => c.curriculumname === CURRICULUM);
    const module = course.grades[0].levels.find((l: any) => l.levelname === MODULE);
    await expect(card(page, MODULE).getByText(/^.*\d+%$/).last()).toContainText(
      percentOf(module)
    );

    const menu = await openMenu(page);
    await menu.getByRole("button", { name: K.myProgress, exact: true }).click();
    await expect(page).toHaveURL(/\/progress/);
    // The course's row, found by the line saying where the learner is in it.
    // (Awards rows show points, a different number, and are not looked at.)
    const where = page.getByText(new RegExp(`^${GRADE} · ${MODULE} · `));
    await expect(where).toBeVisible();
    const row = where.locator("xpath=..");
    await expect(row.getByText(CURRICULUM, { exact: true })).toBeVisible();
    await expect(row.getByText(/^\d+%$/)).toHaveText(percentOf(course));

    const again = await openMenu(page);
    await again.getByRole("button", { name: K.logout, exact: true }).click();
    await expect(page.getByText(K.logoutTitle, { exact: true })).toBeVisible();
    await page.getByTestId("logout-cancel").click();
    await expect(page.getByText(K.logoutTitle, { exact: true })).toHaveCount(0);
    await expect(page).toHaveURL(/\/progress/);
    expect(
      await page.evaluate(() => sessionStorage.getItem("accessToken"))
    ).toBeTruthy();
  });

  test("every profile label and value is inside the window and none overlap", async ({
    page,
  }) => {
    await signIn(page);
    const menu = await openMenu(page);
    await menu.getByRole("button", { name: K.profile, exact: true }).click();
    await expect(page).toHaveURL(/\/profile/);

    // Each label has its value in the element right after it: never empty,
    // and the learner's own where this suite or the app's stored profile
    // knows it.
    const profile = await page.evaluate(() => {
      const root = JSON.parse(localStorage.getItem("persist:root")!);
      return JSON.parse(root.authentication).profile;
    });
    expect(profile.studentfirstname).toBeTruthy();
    expect(profile.studentlastname).toBeTruthy();
    const known: Record<string, string> = {
      [K.profileLabels.studentId]: KIDS_STUDENT.username,
      [K.profileLabels.firstName]: profile.studentfirstname,
      [K.profileLabels.lastName]: profile.studentlastname,
    };
    for (const label of Object.values(K.profileLabels)) {
      const name = page.getByText(label, { exact: true }).last();
      await expect(name).toBeVisible();
      const value = name.locator("xpath=following-sibling::*[1]");
      await expect(value, label).toHaveText(known[label] ?? /\S/);
      await expect(value, label).toBeVisible();
    }

    // Every piece of text the page shows, apart from the header bar and the
    // menu: the card's and both groups' labels, values and titles.
    const count = await page.evaluate(() => {
      const top = 64;
      let n = 0;
      for (const el of Array.from(document.querySelectorAll<HTMLElement>("div, h1, h2, h3"))) {
        const own = Array.from(el.childNodes).some(
          (c) => c.nodeType === Node.TEXT_NODE && c.textContent!.trim()
        );
        const r = el.getBoundingClientRect();
        if (
          own &&
          r.width > 0 &&
          r.bottom > top &&
          !el.closest('[data-testid="kids-menu"]') &&
          !el.closest('[data-testid="offline-banner"]') &&
          getComputedStyle(el).visibility === "visible" &&
          !el.closest('[aria-hidden="true"]')
        ) {
          el.dataset.profileText = String(n++);
        }
      }
      return n;
    });
    expect(count).toBeGreaterThan(0);
    const texts = page.locator("[data-profile-text]");
    await expectInWindow(texts);
    await expectNoOverlap(await texts.all());
  });
}


/** A child's double tap on Try again, with touch. */
export function kidsDoubleTapTest() {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("two quick taps on Try again leave the question open and unanswered", async ({
    page,
  }) => {
    let questions: Question[] = [];
    await rewrite(page, /\/question\/practice\/[^/?]+(\?|$)/, (body) => {
      questions = questionsIn(body);
    });
    await openLesson(page);
    await page.locator('[data-testid^="activity-row-practice-"]').click();
    await answer(page, await questionOnScreen(page, () => questions), false);

    const tryAgain = page.getByTestId("result-tryAgain");
    await expect(tryAgain).toBeVisible();
    await waitForPressesToArm(page);
    const box = (await tryAgain.boundingBox())!;
    const sent: string[] = [];
    page.on("request", (req) => {
      if (req.method() === "POST") sent.push(req.url());
    });
    // Towards the left end of Try again, which is where Submit appears once
    // the question is open again (and takes an empty answer).
    const tap = () =>
      page.touchscreen.tap(box.x + box.width * 0.25, box.y + box.height / 2);
    await tap();
    await page.waitForTimeout(150); // the gap inside the double tap
    await tap();
    // Time for a result to appear and anything to be sent.
    await page.waitForTimeout(1_000);

    await expect(page.getByTestId("result-strip")).toHaveCount(0);
    await expect(page.getByTestId("footer-submit")).toBeVisible();
    expect(sent).toEqual([]);
  });

  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });
}
